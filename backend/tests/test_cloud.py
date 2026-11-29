"""Exercise the real Lua coordination against a disposable local Redis."""
import asyncio
from datetime import datetime, timedelta, timezone
import json
import shutil
import socket
import subprocess
import time
import uuid

import httpx
import pytest

@pytest.fixture(scope='module')
def redis_port(tmp_path_factory):
    if not shutil.which('redis-server') or not shutil.which('redis-cli'):
        pytest.skip('redis-server and redis-cli are required for cloud integration tests')
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0)); port = sock.getsockname()[1]
    process = subprocess.Popen(['redis-server', '--port', str(port), '--bind', '127.0.0.1',
        '--save', '', '--appendonly', 'no', '--dir', str(tmp_path_factory.mktemp('redis'))],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(100):
            if subprocess.run(['redis-cli', '-p', str(port), 'PING'], capture_output=True).stdout.strip() == b'PONG': break
            time.sleep(.02)
        else: raise RuntimeError('Redis did not start')
        yield port
    finally:
        process.terminate(); process.wait(timeout=5)

@pytest.fixture
def command(redis_port):
    def run(*args):
        result = subprocess.run(['redis-cli', '-p', str(redis_port), '--json', *map(str,args)], capture_output=True, text=True, check=True)
        return json.loads(result.stdout)
    return run

@pytest.fixture
def cache_factory(command):
    from backend.app.cloud_cache import RedisCache
    async def transport(request):
        result = await asyncio.to_thread(command, *json.loads(request.content))
        return httpx.Response(200, json={'result':result})
    def make(namespace=None):
        client = httpx.AsyncClient(transport=httpx.MockTransport(transport))
        return RedisCache(client, 'https://redis.example', 'private-test-token', namespace or uuid.uuid4().hex)
    return make

@pytest.mark.asyncio
async def test_only_one_instance_claims_refresh_and_old_owner_cannot_publish(cache_factory, command):
    cache = cache_factory()
    claims = await asyncio.gather(*(cache.claim(str(i)) for i in range(20)))
    owners = [claim for claim in claims if claim.token]
    assert len(owners) == 1
    owner = owners[0]
    assert not await cache.publish('wrong-token', {'hello':'wrong'})
    assert await cache.publish(owner.token, {'hello':'shared'})
    assert (await cache_factory(cache.prefix).claim('next')).state == {'hello':'shared'}
    command('DEL', cache.prefix+':ready')
    old = await cache.claim('old')
    command('DEL', cache.prefix+':lease')
    new = await cache.claim('new')
    assert old.token and new.token
    assert not await cache.publish(old.token, {'hello':'obsolete'})
    assert await cache.publish(new.token, {'hello':'new'})

@pytest.mark.asyncio
async def test_limits_do_not_start_refresh(cache_factory,command):
    from backend.app.cloud_cache import CacheLimited
    # Redis windows use wall-clock minutes; a run crossing the boundary has a new budget.
    for _ in range(3):
        minute=int(command('TIME')[0])//60
        cache,other = cache_factory(),cache_factory()
        for _ in range(8): await cache.claim('one-viewer')
        viewer_limited=False
        try: await cache.claim('one-viewer')
        except CacheLimited:viewer_limited=True
        for i in range(60): await other.claim(str(i))
        global_limited=False
        try: await other.claim('sixty-first')
        except CacheLimited:global_limited=True
        if int(command('TIME')[0])//60 == minute:
            assert viewer_limited and global_limited
            break
    else:pytest.fail('Could not exercise limits within one Redis minute')

@pytest.mark.asyncio
async def test_unavailable_cache_never_falls_back_to_upstream():
    from backend.app.cloud_cache import RedisCache, CacheUnavailable
    async def transport(request): return httpx.Response(429, json={'error':'quota exceeded'})
    async with httpx.AsyncClient(transport=httpx.MockTransport(transport)) as client:
        with pytest.raises(CacheUnavailable):
            await RedisCache(client, 'https://redis.example', 'secret').claim('viewer')


@pytest.mark.asyncio
async def test_journey_budget_and_refresh_claim_are_shared_between_instances(cache_factory, command):
    from backend.app.cloud_cache import CacheLimited
    from backend.app.journey import JourneyCache

    redis = cache_factory()
    first = JourneyCache(redis=redis, api_key='first-key', daily_limit=1)
    second = JourneyCache(redis=cache_factory(redis.prefix), api_key='first-key', daily_limit=1)
    other = JourneyCache(redis=cache_factory(redis.prefix), api_key='other-key', daily_limit=1)
    claims = await asyncio.gather(first.claim('one-flight'), second.claim('one-flight'))
    assert sorted(claims) == [False, True]
    assert await other.claim('one-flight')
    await first.put('one-flight', {'example':'cached'}, 60)
    assert await second.get('one-flight') == {'example':'cached'}
    assert await other.get('one-flight') is None

    day = int(command('TIME')[0]) // 86400
    try:
        await first.reserve()
        with pytest.raises(CacheLimited):
            await second.reserve()
        await other.reserve()
    finally:
        for cache in (first, other):
            command('DEL', f'{cache.budget_key}:day:{day}', cache.budget_key + ':recent')


@pytest.mark.asyncio
async def test_hosted_completed_journeys_share_results_and_provider_rate_limit(monkeypatch, command):
    from backend.app.cloud import create_cloud_app
    from backend.app.config import Settings
    from backend.tests.test_completed_journey import PATH, flights, leg, trace
    from backend.tests.test_usual_journey import PATH as USUAL_PATH

    today = datetime.now(timezone.utc).date()
    day = (today - timedelta(days=2)).isoformat()
    earlier_day = (today - timedelta(days=3)).isoformat()
    start = int(datetime.fromisoformat(day + 'T05:00:00+00:00').timestamp())
    end = start + 3600
    provider_calls = []
    key = str(uuid.uuid4())
    monkeypatch.setenv('CLOUD_CACHE_VERSION', str(uuid.uuid4()))
    monkeypatch.setenv('KV_REST_API_URL', 'https://redis.example')
    monkeypatch.setenv('KV_REST_API_TOKEN', 'private-redis-token')

    async def transport(request):
        if request.url.host == 'redis.example':
            result = await asyncio.to_thread(command, *json.loads(request.content))
            return httpx.Response(200, json={'result':result})
        assert request.url.host == 'api.flyitalyadsb.com' and request.headers['x-api-key'] == key
        provider_calls.append(request.url.path)
        if '/history/' in request.url.path:
            return httpx.Response(200, json=trace(start, [0,1.36,104,0], [3600,21,130,33000]))
        if request.url.path.endswith('SIA638'):
            await asyncio.sleep(.15)
        rows = [leg(day=flight_day, first_seen=start+offset, last_seen=end+offset,
            **{'from':{'airport':'WSSS', 'iata':'SIN', 'time':start+offset},
               'to':{'airport':'RJAA', 'time':end+offset}})
            for flight_day, offset in ((day, 0), (earlier_day, -86400))] if request.url.path.endswith('SIA638') else []
        payload = flights(*rows)
        payload['coverage'].update({'from':(today-timedelta(days=7)).isoformat(), 'to':(today-timedelta(days=1)).isoformat()})
        return httpx.Response(200, json=payload)

    factory = httpx.AsyncClient
    monkeypatch.setattr('backend.app.cloud.httpx.AsyncClient',
        lambda **kwargs: factory(transport=httpx.MockTransport(transport), **kwargs))
    settings = Settings(flyitaly_enabled=True, flyitaly_api_key=key)
    params = {'callsign':'SIA638', 'date':day}

    async def usual_route():
        async with factory(transport=httpx.ASGITransport(app=create_cloud_app(settings)), base_url='http://test') as client:
            return (await client.get(USUAL_PATH, params={'callsign':'SIA638'})).json()

    assert await asyncio.gather(usual_route(), usual_route()) == [
        {'callsign':'SIA638', 'origin':'SIN', 'destination':'RJAA'}] * 2
    for _ in range(2):
        async with factory(transport=httpx.ASGITransport(app=create_cloud_app(settings)), base_url='http://test') as client:
            response = await client.get(PATH, params=params)
            assert response.json()['journey']['points'][-1]['altitude_ft'] == 33000
            assert key not in response.text
    assert provider_calls == ['/v2/flights/callsign/SIA638', f'/v2/history/76cc7a/{day}']
    for index in range(5):
        async with factory(transport=httpx.ASGITransport(app=create_cloud_app(settings)), base_url='http://test') as client:
            response = await client.get(PATH, params={**params, 'callsign':f'SIA{index}'})
            result = response.json()
            assert result['journey'] is None
            assert result.get('retryable', False) is (index == 4)
    assert len(provider_calls) == 6


@pytest.mark.asyncio
async def test_hosted_changi_replays_two_legs_after_one_cold_search(monkeypatch, command):
    from backend.app.cloud import create_cloud_app
    from backend.app.config import Settings
    from backend.app.journey import JourneyCache
    from backend.tests.test_completed_journey import PATH, airport_flights, leg, trace

    today = datetime.now(timezone.utc).date()
    day = today - timedelta(days=3)
    next_day = day + timedelta(days=1)
    midnight = int(datetime.fromisoformat(f'{day}T00:00:00+00:00').timestamp())
    daytime, overnight = midnight + 43200, midnight + 85800
    arrival = midnight + 87000
    other_aircraft = midnight + 7200
    lists_started, finish_lists = asyncio.Event(), asyncio.Event()
    overlapping = asyncio.Event()
    existing_leases = 0
    provider_calls = []
    key = uuid.uuid4().hex
    monkeypatch.setenv('CLOUD_CACHE_VERSION', uuid.uuid4().hex)
    monkeypatch.setenv('KV_REST_API_URL', 'https://redis.example')
    monkeypatch.setenv('KV_REST_API_TOKEN', 'private-redis-token')

    async def transport(request):
        nonlocal existing_leases
        if request.url.host == 'redis.example':
            args = json.loads(request.content)
            result = await asyncio.to_thread(command, *args)
            if args[0] == 'SET' and 'NX' in args and result is None:
                existing_leases += 1
                if existing_leases == 4:
                    overlapping.set()
            return httpx.Response(200, json={'result':result})
        assert request.url.host == 'api.flyitalyadsb.com'
        provider_calls.append(request.url)
        if '/history/76cc7a/' in request.url.path:
            if request.url.path.endswith(str(day)):
                return httpx.Response(200, json=trace(midnight, [43200, 1, 104, 1200], [85800, 2, 105, 3200]))
            return httpx.Response(200, json=trace(midnight + 86400, [600, 1, 104, 900]))
        if '/history/76cc7b/' in request.url.path:
            return httpx.Response(200, json=trace(other_aircraft, [0, 1, 104, 5000], icao='76cc7b'))
        if len(provider_calls) == 4:
            lists_started.set()
        await finish_lists.wait()
        query = request.url.params
        rows = []
        if query['date'] == str(day) and query['type'] == 'departures':
            rows = [leg(first_seen=start, last_seen=start+60, icao=icao, **{'from':{'airport':'WSSS', 'time':start}})
                for start, icao in ((daytime, '76cc7a'), (other_aircraft, '76cc7b'))]
        if query['date'] == str(next_day) and query['type'] == 'arrivals':
            rows = [leg(first_seen=overnight, last_seen=arrival, to={'airport':'WSSS','time':arrival})]
        return httpx.Response(200, json=airport_flights(query['type'], *rows, day=query['date']))

    factory = httpx.AsyncClient
    monkeypatch.setattr('backend.app.cloud.httpx.AsyncClient',
        lambda **kwargs: factory(transport=httpx.MockTransport(transport), **kwargs))
    settings = Settings(flyitaly_enabled=True, flyitaly_api_key=key)
    params = {'date':str(day)}

    async def fetch(**query):
        async with factory(transport=httpx.ASGITransport(app=create_cloud_app(settings)), base_url='http://test') as client:
            response = await client.get(PATH, params={**params, **query})
        assert response.status_code == 200 and response.headers['cache-control'] == 'no-store'
        return response.json()

    first_search = asyncio.create_task(fetch())
    await asyncio.wait_for(lists_started.wait(), 2)
    overlapping_search = asyncio.create_task(fetch())
    try:
        await asyncio.wait_for(overlapping.wait(), 2)
    finally:
        finish_lists.set()
    first, second = await asyncio.gather(first_search, overlapping_search)
    assert first == second
    assert [row['start'] for row in first['legs']] == [overnight, daytime, other_aircraft]
    assert len(provider_calls) == 4

    overnight_replay = await fetch(icao='76cc7a', start=overnight)
    daytime_replay = await fetch(icao='76cc7a', start=daytime)
    assert [point['altitude_ft'] for point in overnight_replay['journey']['points']] == [3200, 900]
    assert [point['altitude_ft'] for point in daytime_replay['journey']['points']] == [1200]

    limited = await fetch(icao='76cc7b', start=other_aircraft)
    assert limited['retryable'] and 'limit' in limited['reason']
    assert limited['journey']['points'] == []
    assert limited['journey']['origin']['icao'] == 'WSSS'
    assert limited['journey']['departureTime'] == other_aircraft
    assert len(provider_calls) == 6
    cache = JourneyCache(api_key=key, provider='flyitalyadsb')
    command('DEL', cache.budget_key + ':recent')
    retried = await fetch(icao='76cc7b', start=other_aircraft)
    assert [point['altitude_ft'] for point in retried['journey']['points']] == [5000]
    assert len(provider_calls) == 7


@pytest.mark.asyncio
async def test_hosted_journey_uses_published_feed_and_refreshes_across_instances(monkeypatch, command):
    from backend.app.cloud import create_cloud_app
    from backend.app.config import Settings
    from backend.app.journey import JourneyCache
    from backend.tests.test_journey import flight, iso, point

    now = int(time.time())
    version = uuid.uuid4().hex
    monkeypatch.setenv('CLOUD_CACHE_VERSION', version)
    monkeypatch.setenv('KV_REST_API_URL', 'https://redis.example')
    monkeypatch.setenv('KV_REST_API_TOKEN', 'private-redis-token')
    mocked_aero = []

    async def transport(request):
        if request.url.host == 'redis.example':
            result = await asyncio.to_thread(command, *json.loads(request.content))
            return httpx.Response(200, json={'result':result})
        if request.url.host == 'opendata.adsb.fi':
            return httpx.Response(200, json={'now':now*1000, 'ac':[{'hex':'aa1234', 'flight':'QTR8176',
                'lat':1.35, 'lon':103.9, 'seen_pos':0, 'alt_baro':36000}]})
        assert request.url.host == 'aeroapi.flightaware.com'
        assert request.headers['x-apikey'] == 'private-test-key'
        mocked_aero.append(request.url.path)
        data = {'positions':[point(now, 1.35, 103.9, 360)]} if request.url.path.endswith('/track') else {
            'flights':[flight(actual_off=iso(now-36000), estimated_on=iso(now+7200))]}
        return httpx.Response(200, json=data)

    client_type = httpx.AsyncClient
    monkeypatch.setattr(httpx, 'AsyncClient', lambda **kwargs: client_type(transport=httpx.MockTransport(transport), **kwargs))
    settings = Settings(live_enabled=True, aeroapi_enabled=True, aeroapi_api_key='private-test-key')
    async with client_type(transport=httpx.ASGITransport(app=create_cloud_app(settings)), base_url='http://test') as client:
        tracks = (await client.get('/api/aircraft')).json()['tracks']
        assert tracks[0]['latest']['position_time'] == now
        params = {'callsign':'QTR8176', 'hex':'aa1234', 'observed_at':now}
        result = (await client.get('/api/journey', params=params)).json()['journey']
        assert result['points'][0]['altitude_ft'] == 36000
        assert len(mocked_aero) == 2

    command('DEL', f'changi:cloud:{version}:snapshot')
    async with client_type(transport=httpx.ASGITransport(app=create_cloud_app(settings)), base_url='http://test') as client:
        same = (await client.get('/api/journey', params={**params, 'id':result['id']})).json()['journey']
        assert same == result and len(mocked_aero) == 2
    budget = JourneyCache(api_key=settings.aeroapi_api_key).budget_key
    command('DEL', budget + ':recent', f'{budget}:day:{now // 86400}')

@pytest.mark.asyncio
async def test_shared_snapshots_preserve_backoff_history_and_original_timestamps(cache_factory, command):
    from backend.app.cloud import CloudFeed
    from backend.app.provider import ProviderResult, ProviderError
    from backend.app.normalize import normalize_record
    from backend.app.config import Settings
    now = [1795300000.0]
    class Provider:
        def __init__(self): self.calls=0
        async def fetch(self):
            self.calls += 1
            record = {'hex':'abc123','lat':1.35,'lon':104,'seen_pos':0,'alt_baro':1000}
            return ProviderResult([normalize_record(record, now[0], now[0], 'live', True)], 0)
    class Limited:
        def __init__(self): self.calls=0
        async def fetch(self): self.calls += 1; raise ProviderError('429',retry_after=120)
    primary, regional = Provider(), Limited()
    cache = cache_factory()
    settings = Settings(live_enabled=True, flyitaly_enabled=True)
    async with httpx.AsyncClient() as client:
        def feed(): return CloudFeed(cache, client, settings, clock=lambda:now[0], providers=(primary,regional))
        first = await feed().snapshot('viewer')
        cached = await feed().snapshot('viewer')
        assert primary.calls == 1 and regional.calls == 1
        assert first.epoch == cached.epoch and first.sequence == cached.sequence
        assert first.status.collection_mode == 'on_demand'
        assert first.status.movements.landings == first.status.movements.takeoffs == 0
        stamp = first.tracks[0].latest.position_time
        now[0] += 16; command('DEL',cache.prefix+':ready')
        second = await feed().snapshot('viewer')
        assert primary.calls == 2 and regional.calls == 1
        assert second.sequence > first.sequence and second.epoch == first.epoch
        assert second.tracks[0].history[0].position_time == stamp
        now[0] += 121
        # A cached old response must hide expired positions without refreshing their timestamps.
        stale = await feed().snapshot('viewer')
        assert not stale.tracks and stale.status.upstream_state == 'unavailable'
        assert stale.server_time == second.server_time

@pytest.mark.asyncio
async def test_throttled_viewer_does_not_exhaust_other_viewers_budget(cache_factory):
    from backend.app.cloud_cache import CacheLimited
    cache=cache_factory()
    for _ in range(65):
        try: await cache.claim('noisy')
        except CacheLimited: pass
    await cache.claim('legitimate')

@pytest.mark.asyncio
async def test_source_retry_is_saved_even_if_final_snapshot_publish_crashes(cache_factory,command):
    from backend.app.cloud import CloudFeed
    from backend.app.cloud_cache import CacheUnavailable
    from backend.app.provider import ProviderError
    from backend.app.config import Settings
    now=[1795300000.0]
    class Denied:
        def __init__(self): self.calls=0
        async def fetch(self): self.calls+=1; raise ProviderError('429',retry_after=120)
    primary,regional=Denied(),Denied()
    cache=cache_factory()
    original=cache.publish
    async def crash(*args): raise CacheUnavailable()
    cache.publish=crash
    async with httpx.AsyncClient() as client:
        with pytest.raises(CacheUnavailable):
            await CloudFeed(cache,client,Settings(live_enabled=True),clock=lambda:now[0],providers=(primary,regional)).snapshot('viewer')
        command('DEL',cache.prefix+':lease'); now[0]+=40;cache.publish=original
        frame=await CloudFeed(cache,client,Settings(live_enabled=True),clock=lambda:now[0],providers=(primary,regional)).snapshot('viewer')
        assert primary.calls==1 and regional.calls==1
        assert not frame.tracks and frame.status.upstream_state=='unavailable'
        assert frame.status.sources['adsb.fi'].next_retry==1795300120

@pytest.mark.parametrize('limited,expected',[(True,429),(False,503)])
def test_cloud_http_errors_are_safe_and_retryable(monkeypatch,limited,expected):
    from fastapi.testclient import TestClient
    from backend.app.cloud import create_cloud_app
    from backend.app.cloud_cache import RedisCache,CacheLimited,CacheUnavailable
    from backend.app.config import Settings
    async def fail(*args): raise CacheLimited() if limited else CacheUnavailable()
    monkeypatch.setattr(RedisCache,'claim',fail)
    with TestClient(create_cloud_app(Settings(live_enabled=True))) as client:
        response=client.get('/api/aircraft',headers={'Origin':'https://perryong.github.io'})
        assert response.status_code==expected
        assert response.headers['retry-after']=='60'
        assert response.headers['access-control-allow-origin']=='https://perryong.github.io'
        assert 'token' not in response.text.lower()
        assert client.get('/api/aircraft?latitude=0').status_code==400
        assert client.get('/api/health',headers={'Origin':'https://evil.example'}).headers.get('access-control-allow-origin') is None


@pytest.mark.asyncio
@pytest.mark.parametrize('kind',['landing','takeoff'])
async def test_cloud_movements_survive_instances_cached_viewers_and_idle_midnight(cache_factory,command,kind):
    from backend.tests.test_movements import track,NOW
    from backend.app.cloud import CloudFeed
    from backend.app.config import Settings
    from backend.app.provider import ProviderResult,ProviderError
    now=[NOW]
    samples=track(kind).history
    for i,o in enumerate(samples):
        o.position_time=o.receipt_time=NOW+i*15
    class Provider:
        calls=0
        failed=False
        async def fetch(self):
            self.calls+=1
            if self.failed: raise ProviderError('timeout')
            return ProviderResult([samples[min(self.calls-1,3)]],0)
    provider=Provider();cache=cache_factory()
    async with httpx.AsyncClient() as client:
        def feed():return CloudFeed(cache_factory(cache.prefix),client,Settings(live_enabled=True),clock=lambda:now[0],providers=(provider,None))
        for i in range(4):
            now[0]=NOW+i*15;command('DEL',cache.prefix+':ready')
            frame=await feed().snapshot(str(i))
        counts=frame.status.movements
        assert counts is not None
        assert getattr(counts,kind+'s')==1
        assert counts.observed_seconds==45
        cached=await asyncio.gather(*(feed().snapshot('reader'+str(i)) for i in range(5)))
        assert all(getattr(f.status.movements,kind+'s')==1 for f in cached)
        assert provider.calls==4
        now[0]+=600;provider.failed=True;command('DEL',cache.prefix+':ready')
        failed=await feed().snapshot('failed')
        assert getattr(failed.status.movements,kind+'s')==1
        assert failed.status.movements.observed_seconds==45
        assert failed.status.movements.unmonitored_seconds==12*3600+600
        now[0]=NOW+12*3600+5  # Singapore midnight + 5, with no refresh.
        midnight=await feed().snapshot('midnight')
        assert midnight.status.movements.day=='2026-11-21'
        assert midnight.status.movements.landings==midnight.status.movements.takeoffs==0
        assert midnight.status.movements.first_observed_at is None
        assert midnight.status.movements.unmonitored_seconds==5


@pytest.mark.asyncio
async def test_failed_cloud_publish_recovers_pending_event_without_losing_saved_ledger(cache_factory,command):
    from backend.tests.test_movements import track,NOW
    from backend.app.cloud import CloudFeed
    from backend.app.cloud_cache import CacheUnavailable
    from backend.app.config import Settings
    from backend.app.provider import ProviderResult
    now=[NOW];cache=cache_factory();samples=track().history
    for i,o in enumerate(samples):o.position_time=o.receipt_time=NOW+i*15
    class Provider:
        calls=0
        async def fetch(self):
            self.calls+=1
            return ProviderResult([samples[min(self.calls-1,3)]],0)
    provider=Provider()
    async with httpx.AsyncClient() as client:
        def feed():return CloudFeed(cache,client,Settings(live_enabled=True),clock=lambda:now[0],providers=(provider,None))
        for i in range(3):
            now[0]=NOW+i*15;command('DEL',cache.prefix+':ready');await feed().snapshot(str(i))
        original=cache.publish
        async def expired_owner(token,state):
            command('DEL',cache.prefix+':lease')
            return await original(token,state)
        cache.publish=expired_owner;now[0]=NOW+45;command('DEL',cache.prefix+':ready')
        with pytest.raises(CacheUnavailable):await feed().snapshot('expired')
        cache.publish=original;now[0]+=1
        recovered=await feed().snapshot('new-owner')
        assert recovered.status.movements.landings==1
        assert recovered.status.movements.observed_seconds==45
        repeated=await feed().snapshot('cached')
        assert repeated.status.movements.landings==1
        assert provider.calls==4


@pytest.mark.asyncio
async def test_cloud_upgrade_initializes_missing_ledger_but_rejects_corrupt_saved_counts(cache_factory,command):
    from backend.app.cloud import CloudFeed
    from backend.app.config import Settings
    from backend.app.provider import ProviderResult
    from backend.tests.test_movements import NOW
    cache=cache_factory();now=[NOW]
    class Provider:
        calls=0
        async def fetch(self):self.calls+=1;return ProviderResult([],0)
    provider=Provider()
    async with httpx.AsyncClient() as client:
        def feed():return CloudFeed(cache,client,Settings(live_enabled=True),clock=lambda:now[0],providers=(provider,None))
        first=await feed().snapshot('first')
        command('DEL',cache.prefix+':ready')
        claim=await cache.claim('upgrade');old=claim.state
        old.pop('movements');old['snapshot']['status']['movements']=None
        assert await cache.publish(claim.token,old)
        now[0]+=15;command('DEL',cache.prefix+':ready')
        migrated=await feed().snapshot('upgrade-reader')
        assert migrated.status.movements.available
        assert migrated.status.movements.first_observed_at==now[0]
        command('DEL',cache.prefix+':ready')
        claim=await cache.claim('corrupt');broken=claim.state
        broken['movements']={}
        assert await cache.publish(claim.token,broken)
        command('DEL',cache.prefix+':ready');now[0]+=15
        before=provider.calls
        with pytest.raises(ValueError):await feed().snapshot('bad-ledger')
        assert provider.calls==before
        # Failed reads must leave the stored ledger untouched, never replace it with zero.
        command('DEL',cache.prefix+':lease')
        assert (await cache.claim('check')).state['movements']=={}


@pytest.mark.asyncio
@pytest.mark.parametrize('damage',['missing','events','coverage'])
async def test_damaged_ledger_with_existing_summary_never_resets_saved_totals(cache_factory,command,damage):
    from backend.app.cloud import CloudFeed
    from backend.app.config import Settings
    from backend.app.provider import ProviderResult
    from backend.tests.test_movements import NOW,track,RUNWAYS
    from backend.app.movements import MovementLedger
    cache=cache_factory();now=[NOW]
    class Provider:
        calls=0
        async def fetch(self):self.calls+=1;return ProviderResult([],0)
    provider=Provider()
    async with httpx.AsyncClient() as client:
        def feed():return CloudFeed(cache,client,Settings(live_enabled=True),clock=lambda:now[0],providers=(provider,None))
        await feed().snapshot('first')
        command('DEL',cache.prefix+':ready')
        claim=await cache.claim('damage');damaged=claim.state
        ledger=MovementLedger(':memory:',RUNWAYS)
        ledger.record([track(start=NOW-30)],NOW,NOW)
        damaged['movements']=ledger.export_state()
        damaged['snapshot']['status']['movements']=ledger.summary(NOW).model_dump(mode='json')
        ledger.close()
        if damage=='missing':damaged.pop('movements')
        else:damaged['movements'][damage]=[]
        assert await cache.publish(claim.token,damaged)
        command('DEL',cache.prefix+':ready');now[0]+=15
        with pytest.raises(ValueError):await feed().snapshot('reader')
        assert provider.calls==1
        command('DEL',cache.prefix+':lease')
        stored=(await cache.claim('inspect')).state
        assert stored['snapshot']['status']['movements']['landings']==1
        if damage=='missing':assert 'movements' not in stored
        else:assert stored['movements'][damage]==[]
