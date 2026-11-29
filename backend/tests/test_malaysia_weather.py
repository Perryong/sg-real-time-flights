"""Airport weather contract with real Redis and controlled model responses."""
import asyncio
import json
import uuid

import httpx
import pytest
import pytest_asyncio

from backend.app import regions, weather
from backend.app.cloud import create_cloud_app
from backend.tests.test_changi_outlook import NOW, outlook_payload
from backend.tests.test_cloud import command, redis_port


@pytest_asyncio.fixture
async def airport_weather(command, monkeypatch, request):
    namespace = 'test:weather:malaysia:' + uuid.uuid4().hex
    requests = []
    calls = []
    clock = {'now': NOW}
    cache_class, feed_class, client_class = weather.WeatherCache, weather.WeatherFeed, httpx.AsyncClient

    async def upstream(http_request):
        if http_request.url.host == 'redis.example':
            args = json.loads(http_request.content)
            calls.append(args)
            return httpx.Response(200, json={'result': await asyncio.to_thread(command, *args)})
        requests.append(http_request)
        assert http_request.url.host == 'api.open-meteo.com'
        params = http_request.url.params
        if params['timezone'] == 'UTC':
            payload = [{
                'latitude': float(lat), 'longitude': float(lon), 'utc_offset_seconds': 0,
                'current_units': {'time': 'unixtime', 'interval': 'seconds', 'wind_speed_10m': 'm/s', 'wind_direction_10m': '°'},
                'current': {'time': NOW - 60, 'interval': 900, 'wind_speed_10m': 4.5, 'wind_direction_10m': 90},
            } for lat, lon in zip(params['latitude'].split(','), params['longitude'].split(','), strict=True)]
            if getattr(request, 'param', None) == 'missing northern sample':
                northernmost = max(range(len(payload)), key=lambda index: payload[index]['latitude'])
                payload[northernmost]['current']['wind_speed_10m'] = None
        else:
            payload = outlook_payload()
            payload.update(latitude=float(params['latitude']), longitude=float(params['longitude']), timezone=params['timezone'])
        return httpx.Response(200, json=payload)

    monkeypatch.setattr(weather, 'WeatherCache', lambda *args, **kwargs: cache_class(*args, **kwargs, prefix=namespace))
    monkeypatch.setattr(weather, 'WeatherFeed', lambda *args: feed_class(*args, clock=lambda: clock['now']))
    monkeypatch.setattr(httpx, 'AsyncClient', lambda **kwargs: client_class(transport=httpx.MockTransport(upstream)))
    monkeypatch.setenv('KV_REST_API_URL', 'https://redis.example')
    monkeypatch.setenv('KV_REST_API_TOKEN', 'test-redis-only-secret')
    monkeypatch.setenv('VERCEL', '1')
    async with client_class(transport=httpx.ASGITransport(app=create_cloud_app()), base_url='https://app.example') as client:
        async def get(region, layer, viewer=None):
            return await client.get('/api/weather', params={'region': region, 'layer': layer},
                                    headers={'x-vercel-forwarded-for': viewer or uuid.uuid4().hex})
        yield get, requests, calls, clock, namespace


@pytest.mark.asyncio
async def test_model_wind_is_scoped_to_the_selected_airport(airport_weather):
    get, requests, *_ = airport_weather
    kuala_lumpur, kota_kinabalu = await asyncio.gather(get('my-wmkk', 'wind_regional'), get('my-wbkk', 'wind_regional'))
    assert kuala_lumpur.status_code == kota_kinabalu.status_code == 200
    for key, response in [('my-wmkk', kuala_lumpur), ('my-wbkk', kota_kinabalu)]:
        frame = response.json()
        assert frame['region'] == key and frame['coverage_km'] == 200 and frame['source'] == 'Open-Meteo'
        assert len(frame['points']) == 13
        center = next(point for point in frame['points'] if point['id'] == 'regional:0:0')
        airport = regions.MALAYSIA_AIRPORTS[key]
        assert (center['lat'], center['lon']) == pytest.approx((airport['lat'], airport['lon']))
        cached = await get(key, 'wind_regional')
        assert cached.json()['points'] == frame['points']
    singapore = await get('singapore', 'wind_regional')
    assert singapore.status_code == 200 and singapore.json()['coverage_km'] == 500
    assert 'region' not in singapore.json() and len(singapore.json()['points']) == 49
    assert len(requests) == 3


@pytest.mark.asyncio
async def test_nationwide_wind_areas_have_independent_frames_and_share_the_provider_budget(airport_weather, command):
    get, requests, _, _, namespace = airport_weather
    areas = {'my-peninsular': (620, 4, 101.75), 'my-east': (780, 4.15, 114.5)}
    responses = await asyncio.gather(*(get(region, 'wind_regional') for region in areas))
    for (region, (coverage, lat, lon)), response in zip(areas.items(), responses, strict=True):
        assert response.status_code == 200
        frame = response.json()
        assert frame['region'] == region and frame['coverage_km'] == coverage
        assert frame['state'] == 'fresh' and frame['retry_after'] == 900
        assert len(frame['points']) == 21
        center = next(point for point in frame['points'] if point['id'] == 'regional:0:0')
        assert (center['lat'], center['lon']) == pytest.approx((lat, lon))
        cached = await get(region, 'wind_regional')
        assert cached.json()['points'] == frame['points']
    assert len(requests) == 2

    budget_key = namespace + ':open-meteo:malaysia'
    now = int(command('TIME')[0])
    assert int(command('GET', budget_key)) == pytest.approx(now + 840, abs=3)
    assert (await get('my-wmkk', 'changi_outlook')).status_code == 200
    assert int(command('GET', budget_key)) == pytest.approx(now + 860, abs=3)
    command('SET', budget_key, now + 7900)
    assert (await get('my-wmkk', 'wind_regional')).status_code == 429
    assert len(requests) == 3


@pytest.mark.asyncio
async def test_nationwide_wind_areas_do_not_allow_other_weather_layers(airport_weather):
    get, requests, calls, *_ = airport_weather
    for region in ('my-peninsular', 'my-east'):
        for layer in ('wind', 'changi_outlook', 'radar', 'radar_wide', 'radar_history'):
            assert (await get(region, layer)).status_code == 400
    assert requests == calls == []


def has_complete_cell_at(points, lat, lon):
    grid = {tuple(map(int, point['id'].split(':')[1:])): point for point in points}
    for row, col in grid:
        keys = [(row, col), (row, col+1), (row+1, col+1), (row+1, col)]
        if not all(key in grid for key in keys):
            continue
        quad = [grid[key] for key in keys]
        if all((end['lon']-start['lon'])*(lat-start['lat']) >= (end['lat']-start['lat'])*(lon-start['lon'])
               for start, end in zip(quad, quad[1:] + quad[:1], strict=True)):
            return True
    return False


@pytest.mark.asyncio
@pytest.mark.parametrize('airport_weather', ['missing northern sample'], indirect=True)
async def test_nationwide_wind_supports_every_airport_without_an_outlying_sample(airport_weather):
    get, *_ = airport_weather
    point_sets = []
    for region in ('my-peninsular', 'my-east'):
        response = await get(region, 'wind_regional')
        assert response.status_code == 200
        points = response.json()['points']
        assert len(points) == 20
        point_sets.append(points)
    for airport in regions.MALAYSIA_AIRPORTS.values():
        supporting_areas = sum(has_complete_cell_at(points, airport['lat'], airport['lon']) for points in point_sets)
        assert supporting_areas == 1, airport['name']


@pytest.mark.asyncio
async def test_east_malaysia_outlook_names_airport_and_rolls_over_at_local_midnight(airport_weather):
    get, requests, _, clock, _ = airport_weather
    response = await get('my-wbkk', 'changi_outlook')
    assert response.status_code == 200
    frame = response.json()
    airport = regions.MALAYSIA_AIRPORTS['my-wbkk']
    assert frame['region'] == 'my-wbkk' and frame['location'] == {key: airport[key] for key in ('name', 'lat', 'lon')}
    assert frame['current'] == {'humidity_pct': 0, 'pressure_msl_hpa': 1010.4}
    assert [day['date'] for day in frame['daily']] == ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']
    clock['now'] += 360
    response = await get('my-wbkk', 'changi_outlook')
    assert response.status_code == 200
    assert response.json()['daily'][-1] == {'date': '2026-12-06', 'weather_code': None, 'low_c': None, 'high_c': None}
    requested, = requests
    assert (float(requested.url.params['latitude']), float(requested.url.params['longitude'])) == (airport['lat'], airport['lon'])
    assert requested.url.params['timezone'] in ('Asia/Kuala_Lumpur', 'Asia/Kuching')
    assert requested.url.params['forecast_days'] == '6'


@pytest.mark.asyncio
async def test_malaysian_radar_is_unavailable_without_requesting_singapore_weather(airport_weather):
    get, requests, calls, *_ = airport_weather
    for layer in ('radar', 'radar_wide', 'radar_history', 'wind'):
        response = await get('my-wmkk', layer)
        assert response.status_code == 503
        frame = response.json()
        assert frame['region'] == 'my-wmkk' and frame['state'] == 'unavailable'
        assert frame.get('radar') is None and not frame.get('frames') and not frame.get('stations')
    for region in ('my-arbitrary', 'london', '', 'my-wmkk%26latitude=4'):
        assert (await get(region, 'wind_regional')).status_code == 400
    assert requests == calls == []


@pytest.mark.asyncio
async def test_open_meteo_allowance_is_shared_by_malaysian_airports_and_weighted_by_model_locations(airport_weather, command):
    get, requests, _, _, namespace = airport_weather
    assert (await get('my-wmkk', 'wind_regional')).status_code == 200
    budget_key = namespace + ':open-meteo:malaysia'
    now = int(command('TIME')[0])
    assert int(command('GET', budget_key)) == pytest.approx(now + 260, abs=3)
    command('SET', budget_key, now + 7900)
    assert (await get('my-wmkk', 'wind_regional')).status_code == 200
    limited = await get('my-wbkk', 'wind_regional')
    assert limited.status_code == 429 and int(limited.headers['retry-after']) > 0
    assert (await get('my-wbkk', 'changi_outlook')).status_code == 200
    assert (await get('singapore', 'wind_regional')).status_code == 200
    assert len(requests) == 3
