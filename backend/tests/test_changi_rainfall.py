import asyncio
import json
import uuid
from datetime import datetime, timedelta, timezone

import httpx
import pytest
import pytest_asyncio

from backend.app import weather
from backend.tests.test_cloud import command, redis_port
from backend.tests.test_weather import NOW, radar_payload
from deploy.vercel.app import app


RAIN_URL = 'https://api-open.data.gov.sg/v2/real-time/api/rainfall'
RADAR_URL = 'https://api-open.data.gov.sg/v2/real-time/api/weather-radar-images/70km'
LAYER = 'changi_rainfall'
SGT = timezone(timedelta(hours=8))


def reading_group(age, value, station='S24'):
    return {'timestamp': datetime.fromtimestamp(NOW - age, SGT).isoformat(),
            'data': [{'stationId': 'S107', 'value': 9.4}, {'stationId': station, 'value': value}]}


def rainfall_payload(value=1.2):
    return {'code': 0, 'errorMsg': '', 'data': {
        'readingType': 'TB1 Rainfall 5 Minute Total F', 'readingUnit': 'mm',
        'stations': [{'id': 'S24', 'name': 'Changi Meteorological Station'}],
        'readings': [reading_group(360, 2.4), reading_group(60, value)],
    }}


@pytest_asyncio.fixture
async def rainfall_api(command, monkeypatch):
    namespace = 'test:weather:rainfall:' + uuid.uuid4().hex
    clock = {'now': NOW}
    provider = {'rainfall': rainfall_payload(), 'rainfall_status': 200, 'radar_status': 200}
    requests = []
    client_class, cache_class, feed_class = httpx.AsyncClient, weather.WeatherCache, weather.WeatherFeed

    async def upstream(request):
        if request.url.host == 'redis.example':
            args = json.loads(request.content)
            return httpx.Response(200, json={'result': await asyncio.to_thread(command, *args)})
        url = str(request.url)
        requests.append(url)
        assert request.headers['x-api-key'] == 'test-nea-only'
        assert url in (RAIN_URL, RADAR_URL)
        if url == RAIN_URL and provider.get('hold_rainfall'):
            started, release = provider['hold_rainfall']
            started.set()
            await release.wait()
        status = provider['rainfall_status'] if url == RAIN_URL else provider['radar_status']
        if status != 200:
            return httpx.Response(status, headers={'Retry-After': '900'}, text='private provider details')
        return httpx.Response(200, json=provider['rainfall'] if url == RAIN_URL else radar_payload())

    monkeypatch.setattr(weather, 'WeatherCache', lambda *args, **kwargs: cache_class(*args, **kwargs, prefix=namespace))
    monkeypatch.setattr(weather, 'WeatherFeed', lambda *args: feed_class(*args, clock=lambda: clock['now']))
    monkeypatch.setattr(httpx, 'AsyncClient', lambda **kwargs: client_class(transport=httpx.MockTransport(upstream)))
    monkeypatch.setenv('KV_REST_API_URL', 'https://redis.example')
    monkeypatch.setenv('KV_REST_API_TOKEN', 'test-redis-only')
    monkeypatch.setenv('DATAGOV_API_KEY', 'test-nea-only')
    monkeypatch.setenv('VERCEL', '1')
    async with client_class(transport=httpx.ASGITransport(app=app), base_url='https://app.example') as client:
        async def get(layer=LAYER, region=None, viewer=None):
            params = {'layer': layer}
            if region is not None:
                params['region'] = region
            return await client.get('/api/weather', params=params, headers={
                'x-vercel-forwarded-for': viewer or uuid.uuid4().hex, 'Origin': 'https://perryong.github.io',
            })
        yield get, provider, requests, clock, namespace


@pytest.mark.asyncio
@pytest.mark.parametrize('value', [0, 1.2])
async def test_rainfall_uses_newest_s24_reading_in_millimetres_and_shares_it(rainfall_api, value):
    get, provider, requests, *_ = rainfall_api
    provider['rainfall'] = rainfall_payload(value)
    first = await get()
    cached = await get(region='singapore')
    assert first.status_code == cached.status_code == 200
    assert first.json() == {
        'layer': LAYER, 'state': 'fresh', 'rainfall_mm': value, 'observed_at': NOW - 60,
        'fetched_at': NOW, 'retry_after': 300, 'message': None,
    }
    cached_frame = cached.json()
    assert 0 < cached_frame.pop('retry_after') <= 300
    assert cached_frame == {key: value for key, value in first.json().items() if key != 'retry_after'}
    assert first.headers['access-control-allow-origin'] == 'https://perryong.github.io'
    assert requests == [RAIN_URL]


@pytest.mark.asyncio
@pytest.mark.parametrize('result', [200, 503])
async def test_cold_rainfall_waiters_retry_soon_and_receive_the_shared_result(rainfall_api, result):
    get, provider, requests, *_ = rainfall_api
    provider['rainfall_status'] = result
    started, release = asyncio.Event(), asyncio.Event()
    provider['hold_rainfall'] = (started, release)
    owner = asyncio.create_task(get(viewer='owner'))
    try:
        await asyncio.wait_for(started.wait(), 2)
        waiting = await get(viewer='follower')
        assert waiting.status_code == 202 and waiting.headers['retry-after'] == '15'
        assert waiting.json() == {
            'layer': LAYER, 'state': 'unavailable', 'rainfall_mm': None, 'observed_at': None, 'fetched_at': None,
            'retry_after': 15, 'message': 'Loading the shared Changi rainfall observation',
        }
        assert requests == [RAIN_URL]
    finally:
        release.set()
        first = await owner
    retried = await get(viewer='follower')
    assert retried.status_code == first.status_code == result
    assert retried.json()['rainfall_mm'] == first.json()['rainfall_mm'] == (1.2 if result == 200 else None)
    assert retried.json()['observed_at'] == first.json()['observed_at']
    assert requests == [RAIN_URL]


@pytest.mark.asyncio
async def test_cached_rainfall_ages_from_observation_and_stops_showing_the_amount(rainfall_api):
    get, _, requests, clock, _ = rainfall_api
    assert (await get()).status_code == 200
    for age, state, value, status in [(600, 'fresh', 1.2, 200), (601, 'stale', 1.2, 200),
                                      (1800, 'stale', 1.2, 200), (1801, 'unavailable', None, 503)]:
        clock['now'] = NOW - 60 + age
        response = await get()
        frame = response.json()
        assert response.status_code == status
        assert (frame['state'], frame['rainfall_mm'], frame['observed_at'], frame['fetched_at']) == (
            state, value, NOW - 60, NOW,
        )
    assert requests == [RAIN_URL]


@pytest.mark.asyncio
@pytest.mark.parametrize('damage', ['station', 'no groups', 'wrong unit', 'wrong interval', 'duplicate station',
                                    'duplicate group', 'future', 'invalid time', 'number string', 'negative', 'boolean',
                                    'oversized number', 'missing value', 'wrong shape'])
async def test_missing_or_invalid_latest_rainfall_is_unavailable(rainfall_api, damage):
    get, provider, requests, *_ = rainfall_api
    data = provider['rainfall']['data']
    _, newest = data['readings']
    if damage == 'station': newest['data'].pop()
    if damage == 'no groups': data['readings'] = []
    if damage == 'wrong unit': data['readingUnit'] = 'cm'
    if damage == 'wrong interval': data['readingType'] = 'Daily rainfall'
    if damage == 'duplicate station': newest['data'].append({'stationId': 'S24', 'value': 7})
    if damage == 'duplicate group': data['readings'].append(reading_group(60, 7))
    if damage == 'future': newest['timestamp'] = datetime.fromtimestamp(NOW + 31, SGT).isoformat()
    if damage == 'invalid time': newest['timestamp'] = 'yesterday'
    if damage == 'number string': newest['data'][1]['value'] = '0'
    if damage == 'negative': newest['data'][1]['value'] = -1
    if damage == 'boolean': newest['data'][1]['value'] = False
    if damage == 'oversized number': newest['data'][1]['value'] = 10**400
    if damage == 'missing value': newest['data'][1]['value'] = None
    if damage == 'wrong shape': newest['data'] = {'stationId': 'S24', 'value': 9}
    for _ in range(2):
        response = await get()
        frame = response.json()
        assert response.status_code == 503
        assert frame['state'] == 'unavailable'
        assert frame['rainfall_mm'] is None and frame['observed_at'] is None
    assert requests == [RAIN_URL]


@pytest.mark.asyncio
async def test_a_new_response_without_s24_replaces_a_cached_reading(rainfall_api, command):
    get, provider, requests, clock, namespace = rainfall_api
    assert (await get()).json()['rainfall_mm'] == 1.2
    command('DEL', namespace + ':' + LAYER + ':retry')
    clock['now'] += 300
    provider['rainfall']['data']['readings'].append(reading_group(-240, 7, station='S120'))
    for _ in range(2):
        response = await get()
        assert response.status_code == 503 and response.json()['rainfall_mm'] is None
    assert requests == [RAIN_URL, RAIN_URL]


@pytest.mark.asyncio
async def test_failed_rainfall_refresh_clears_the_previous_measurement(rainfall_api, command):
    get, provider, requests, _, namespace = rainfall_api
    assert (await get()).json()['rainfall_mm'] == 1.2
    command('DEL', namespace + ':' + LAYER + ':retry')
    provider['rainfall_status'] = 503
    response = await get()
    assert response.status_code == 503
    assert response.json()['state'] == 'unavailable' and response.json()['rainfall_mm'] is None
    assert requests == [RAIN_URL, RAIN_URL]


@pytest.mark.asyncio
async def test_invalid_cached_rainfall_is_never_exposed(rainfall_api, command):
    get, _, requests, _, namespace = rainfall_api
    frame = (await get()).json()
    frame['rainfall_mm'] = True
    command('SET', namespace + ':' + LAYER + ':data', json.dumps({'frame': frame}))
    response = await get()
    assert response.status_code == 503 and response.headers['retry-after'] == '60'
    assert response.json()['state'] == 'unavailable' and response.json()['rainfall_mm'] is None
    assert requests == [RAIN_URL]


@pytest.mark.asyncio
@pytest.mark.parametrize(('failed_feed', 'status'), [('rainfall', 429), ('rainfall', 503), ('radar', 503)])
async def test_radar_and_rainfall_use_independent_upstreams_and_cache(rainfall_api, failed_feed, status):
    get, provider, requests, *_ = rainfall_api
    provider[f'{failed_feed}_status'] = status
    for _ in range(2):
        rainfall, radar = await get(), await get('radar')
        failed = rainfall if failed_feed == 'rainfall' else radar
        assert failed.status_code == 503 and int(failed.headers['retry-after']) >= 899
        assert 'private' not in failed.text
        if failed_feed == 'rainfall':
            assert rainfall.json()['rainfall_mm'] is None and radar.json()['radar']['observed_at'] == NOW - 60
        else:
            assert rainfall.json()['rainfall_mm'] == 1.2 and radar.json()['radar'] is None
    assert requests == [RAIN_URL, RADAR_URL]


@pytest.mark.asyncio
async def test_rainfall_is_singapore_only_and_shares_the_weather_request_allowance(rainfall_api, command):
    get, provider, requests, *_ = rainfall_api
    provider['rainfall'] = rainfall_payload(0)
    for _ in range(5):
        outside = await get(region='my-wbkk', viewer='one')
        assert outside.status_code == 503
        assert outside.json()['state'] == 'unavailable' and outside.json()['rainfall_mm'] is None
    assert (await get(region='my-east', viewer='one')).status_code == 400
    assert requests == []
    for viewer in ('one', 'two'):
        minute = int(command('TIME')[0]) // 60
        for layer in (LAYER, 'radar', 'radar', 'radar'):
            assert (await get(layer, viewer=viewer)).status_code == 200
        limited = await get(viewer=viewer)
        if int(command('TIME')[0]) // 60 == minute:
            break
    assert limited.status_code == 429 and limited.headers['retry-after'] == '60'
    assert limited.json()['state'] == 'unavailable' and limited.json()['rainfall_mm'] is None
    assert requests == [RAIN_URL, RADAR_URL]
