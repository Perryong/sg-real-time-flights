import httpx
import pytest
from fastapi.testclient import TestClient

from backend.app.cloud import create_cloud_app
from backend.app.config import Settings
from backend.app.main import create_app
from backend.tests.test_completed_journey import KEY, NOW, flights, leg, timestamp, make_client


PATH = '/api/journey/usual'
PARAMS = {'callsign':'SIA638'}
UNKNOWN = {**PARAMS, 'origin':None, 'destination':None}
SIN = {'airport':'WSSS', 'iata':'SIN', 'name':'Singapore Changi Airport', 'seen':'low'}
NRT = {'airport':'RJAA', 'iata':'NRT', 'name':'Narita International Airport', 'seen':'low'}
HND = {'airport':'RJTT', 'iata':'HND'}


def daily_leg(day, origin=SIN, destination=NRT, **overrides):
    start = timestamp(day + 'T23:55:00+00:00')
    end = start + 7800
    return leg(**{'day':day, 'first_seen':start, 'last_seen':end, 't':'B78X', 'duration_min':130,
        'from':None if origin is None else {'time':start, **origin},
        'to':None if destination is None else {'time':end, **destination}, **overrides})


@pytest.mark.parametrize('rows, origin, destination', [
    ([daily_leg('2026-11-26'), daily_leg('2026-11-27', {'airport':'WSSS'}, {'airport':'RJAA'})], 'SIN', 'NRT'),
    ([daily_leg('2026-11-26', None), daily_leg('2026-11-27', None)], None, 'NRT'),
    ([daily_leg('2026-11-26', {'airport':'WSSS'}), daily_leg('2026-11-27', {'airport':'WSSS'}, HND)], 'WSSS', None),
    ([daily_leg('2026-11-25'), daily_leg('2026-11-26'), daily_leg('2026-11-27', SIN, HND)], 'SIN', None),
    ([daily_leg('2026-11-26'), daily_leg('2026-11-27', {**SIN, 'time':1})], None, 'NRT'),
    ([daily_leg('2026-11-26', None, {'iata':'NRT'}), daily_leg('2026-11-27', None, {'airport':'RJAA'})], None, None),
    ([daily_leg('2026-11-26'), daily_leg('2026-11-26', icao='76CC7A')], None, None),
    ([], None, None),
])
def test_usual_journey_requires_independent_agreement_across_distinct_flights(monkeypatch, rows, origin, destination):
    requests = []

    def upstream(request):
        assert request.url.host == 'api.flyitalyadsb.com'
        assert request.url.path == '/v2/flights/callsign/SIA638'
        assert list(request.url.params.multi_items()) == [('days', '7')]
        assert request.headers['x-api-key'] == KEY
        requests.append(request.url.path)
        return httpx.Response(200, json=flights(*rows))

    with make_client(monkeypatch, upstream) as client:
        response = client.get(PATH, params={'callsign':' sia638 '})
        assert response.status_code == 200
        assert response.json() == {**PARAMS, 'origin':origin, 'destination':destination}
        assert response.headers['cache-control'] == 'no-store'
        assert KEY not in response.text
        assert client.get(PATH, params=PARAMS).json() == response.json()
    assert len(requests) == 1


def test_usual_journey_excludes_ineligible_observations(monkeypatch):
    with make_client(monkeypatch, lambda request: httpx.Response(200, json={
        **flights(
            daily_leg('2026-11-20'),
            daily_leg('2026-11-27'),
            daily_leg('2026-11-25', callsign='SIA639', r='SIA638'),
            daily_leg('2026-11-25', callsign=None, r='SIA638'),
            daily_leg('2026-11-25', icao='invalid'),
            daily_leg('2026-11-25', last_seen=NOW + 1),
            daily_leg('2026-11-25', first_seen=timestamp('2026-11-24T23:55:00+00:00')),
            daily_leg('2026-11-26'), missing=('2026-11-26',)),
        'coverage':{'from':'2026-11-20', 'to':'2026-11-29', 'missing':['2026-11-26']},
        'today':{'flights':[daily_leg('2026-11-28'), daily_leg('2026-11-28', icao='76cc7b')]},
    })) as client:
        assert client.get(PATH, params=PARAMS).json() == UNKNOWN


def test_usual_journey_rejects_mismatched_provider_identity(monkeypatch):
    payload = flights(daily_leg('2026-11-26'), daily_leg('2026-11-27'))
    payload['callsign'] = 'SIA639'
    with make_client(monkeypatch, lambda request: httpx.Response(200, json=payload)) as client:
        assert client.get(PATH, params=PARAMS).json() == UNKNOWN


@pytest.mark.parametrize('rows, destination', [
    ([daily_leg('2026-11-26', None), daily_leg('2026-11-27', None)], 'NRT'),
    ([], None),
])
def test_usual_journey_caches_valid_history_past_raw_cache_until_utc_rollover(monkeypatch, rows, destination):
    clock = [timestamp('2026-11-28T23:55:00+00:00')]
    requests = []

    def upstream(request):
        requests.append(request.url.path)
        return httpx.Response(200, json=flights(*rows))

    with make_client(monkeypatch, upstream, clock=lambda: clock[0]) as client:
        expected = {**UNKNOWN, 'destination':destination}
        assert client.get(PATH, params=PARAMS).json() == expected
        clock[0] += 180
        assert client.get(PATH, params=PARAMS).json() == expected
        assert len(requests) == 1
        clock[0] = timestamp('2026-11-29T00:00:00+00:00')
        assert client.get(PATH, params=PARAMS).json() == expected
        assert len(requests) == 2


@pytest.mark.parametrize('bad_payload', [
    {'flights':[]},
    {'flights':[], 'coverage':{'from':'invalid', 'to':'2026-11-27', 'missing':[]}},
    flights({'icao':'invalid', 'callsign':'SIA638', 'day':'2026-11-27'}),
    flights(daily_leg('2026-11-26', {'airport':'invalid'})),
    flights(missing=('2026-11-27',)),
    flights(missing=('2026-11-24',)),
])
def test_usual_journey_refreshes_incomplete_or_invalid_history_after_raw_cache(monkeypatch, bad_payload):
    clock = [NOW]
    results = iter((bad_payload, flights(daily_leg('2026-11-26'), daily_leg('2026-11-27'))))

    def upstream(request):
        return httpx.Response(200, json=next(results))

    with make_client(monkeypatch, upstream, clock=lambda: clock[0]) as client:
        assert client.get(PATH, params=PARAMS).json() == UNKNOWN
        clock[0] += 180
        assert client.get(PATH, params=PARAMS).json() == {**PARAMS, 'origin':'SIN', 'destination':'NRT'}


@pytest.mark.parametrize('factory', [create_app, create_cloud_app])
def test_usual_journey_without_provider_key_returns_unknown(factory):
    with TestClient(factory(Settings(flyitaly_enabled=True))) as client:
        assert client.get(PATH, params=PARAMS).json() == UNKNOWN


@pytest.mark.parametrize('query', ['callsign=%2Fetc', 'callsign=SIA638&callsign=SIA639', 'icao=76cc7a'])
def test_usual_journey_does_not_request_history_for_invalid_queries(monkeypatch, query):
    def unexpected(request):
        pytest.fail('Invalid query reached FlyItalyADSB')

    with make_client(monkeypatch, unexpected) as client:
        assert client.get(f'{PATH}?{query}').json() == {'callsign':'', 'origin':None, 'destination':None}


@pytest.mark.parametrize('status', [401, 404, 429, 503])
def test_usual_journey_returns_unknown_and_limits_retries_during_provider_failure(monkeypatch, status):
    requests = []

    def upstream(request):
        requests.append(request.url.path)
        return httpx.Response(status, json={'error':KEY})

    with make_client(monkeypatch, upstream) as client:
        assert client.get(PATH, params=PARAMS).json() == UNKNOWN
        assert client.get(PATH, params=PARAMS).json() == UNKNOWN
    assert len(requests) == 1
