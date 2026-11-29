"""Dated journeys observed by FlyItalyADSB's receiver network."""
import asyncio
from dataclasses import asdict, dataclass
from datetime import date, datetime, timedelta, timezone
import re
import time
import uuid

from fastapi import Request
from fastapi.responses import JSONResponse
import httpx

from .cloud_cache import CacheLimited, CacheUnavailable
from .journey import (CALLSIGN, HEX, REFRESH_SECONDS, JourneyAccessDenied, JourneyCache, coordinate, empty,
    label, normalized_callsign, read_journey_payload, retry_after_seconds)
from .normalize import number
from .provider import FLYITALY_API_URL

HISTORY_DAYS = 7
USUAL_CACHE_SECONDS = 6 * 3600
UNKNOWN_AIRPORTS = {'origin':None, 'destination':None}
MAX_LEG_SECONDS = 26 * 3600
DISABLED = 'Completed journeys are unavailable on this server.'
UNAVAILABLE = 'FlyItalyADSB journey history is temporarily unavailable.'
LIMITED = 'Completed journey lookups have reached their current limit.'
DATE = re.compile(r'[0-9]{4}-[0-9]{2}-[0-9]{2}')
TIMESTAMP = re.compile(r'[0-9]{1,12}')
COVERAGE = 'FlyItalyADSB has no flight history coverage for this UTC date yet.'
TRACE_STALE, TRACE_LEG_START = 1, 2
TRACE_CACHE_POINTS = 8000
TRANSIENT_ERRORS = (httpx.HTTPError, TimeoutError, ValueError, OverflowError)


@dataclass(frozen=True)
class ObservedLeg:
    icao: str
    callsign: str | None
    start: int
    end: int
    origin: dict | None
    departure: int | None
    destination: dict | None
    arrival: int | None


@dataclass(frozen=True)
class AirportArchive:
    legs: list[tuple[str, ObservedLeg]] | None
    reason: str | None = None
    retryable: bool = False


def utc_day(timestamp):
    return datetime.fromtimestamp(timestamp, timezone.utc).date()


def in_coverage(coverage, day):
    if not isinstance(coverage, dict):
        return False
    lower, upper, missing = coverage.get('from'), coverage.get('to'), coverage.get('missing')
    return isinstance(lower, str) and isinstance(upper, str) and isinstance(missing, list) and (
        lower <= day <= upper and day not in missing)


def observed_endpoint(value, start, end):
    if not isinstance(value, dict):
        return None, None
    icao_code, iata_code, name = (label(value.get(key)) for key in ('airport', 'iata', 'name'))
    icao = icao_code if icao_code and re.fullmatch(r'[A-Z0-9]{4}', icao_code) else None
    iata = iata_code if iata_code and re.fullmatch(r'[A-Z0-9]{3}', iata_code) else None
    if not (icao or iata or name):
        return None, None
    timestamp = value.get('time')
    return {'icao':icao, 'iata':iata, 'name':name, 'city':None,
        'lat':coordinate(value.get('lat'), 90), 'lon':coordinate(value.get('lon'), 180)}, (
        timestamp if type(timestamp) is int and start <= timestamp <= end else None)


def observed_leg(row, day, now):
    if not isinstance(row, dict):
        raise ValueError('Invalid observed leg')
    icao = label(row.get('icao'))
    start, end = row.get('first_seen'), row.get('last_seen')
    if not icao or not HEX.fullmatch(icao.lower()) or type(start) is not int or type(end) is not int:
        raise ValueError('Invalid observed leg')
    if not 0 < start < end <= now or end - start > MAX_LEG_SECONDS or day is not None and utc_day(start) != day:
        raise ValueError('Invalid observed leg times')
    origin, departure = observed_endpoint(row.get('from'), start, end)
    destination, arrival = observed_endpoint(row.get('to'), start, end)
    callsign = label(row.get('callsign'))
    callsign = normalized_callsign(callsign) if callsign else None
    if callsign and not CALLSIGN.fullmatch(callsign):
        callsign = None
    return ObservedLeg(icao.lower(), callsign, start, end, origin, departure, destination, arrival)


def covered_history_days(coverage, today):
    lower, upper, missing = (coverage.get(key) for key in ('from', 'to', 'missing'))
    if not isinstance(missing, list):
        return set()
    dates = [lower, upper, *missing]
    if any(not isinstance(day, str) or not DATE.fullmatch(day) for day in dates):
        return set()
    try:
        first, last, *gaps = map(date.fromisoformat, dates)
    except ValueError:
        return set()
    days = (today - timedelta(days=offset) for offset in range(1, HISTORY_DAYS + 1))
    return {day for day in days if first <= day <= last and day not in gaps}


def agreed_airport(votes):
    if len({flight for flight, _, _ in votes}) < 2:
        return None
    icaos = {icao for _, icao, _ in votes if icao}
    iatas = {iata for _, _, iata in votes if iata}
    if len(icaos) > 1 or len(iatas) > 1:
        return None
    if icaos and iatas and not any(icao and iata for _, icao, iata in votes):
        return None
    return next(iter(iatas or icaos), None)


def usual_airports(history, callsign, today, now):
    response_callsign = history.get('callsign', callsign)
    if not isinstance(response_callsign, str) or normalized_callsign(response_callsign) != callsign:
        return UNKNOWN_AIRPORTS, False
    covered = covered_history_days(history['coverage'], today)
    cacheable = len(covered) == HISTORY_DAYS
    votes = {'origin':[], 'destination':[]}
    for row in history['flights']:
        try:
            leg = observed_leg(row, None, now)
        except ValueError:
            cacheable = False
            continue
        day = utc_day(leg.start)
        if leg.callsign != callsign or row.get('day', day.isoformat()) != day.isoformat():
            cacheable = False
            continue
        if day not in covered:
            cacheable = False
            continue
        if leg.departure is not None and leg.arrival is not None and leg.departure > leg.arrival:
            cacheable = False
            continue
        for field, key, airport, observed_at in (
            ('origin', 'from', leg.origin, leg.departure),
            ('destination', 'to', leg.destination, leg.arrival),
        ):
            endpoint = row.get(key)
            if endpoint is None:
                continue
            if not isinstance(endpoint, dict) or (endpoint.get('time') is not None and observed_at is None):
                cacheable = False
                continue
            if any(endpoint.get(key) not in (None, '') and not (airport and airport[code])
                    for key, code in (('airport', 'icao'), ('iata', 'iata'))):
                cacheable = False
            if airport and (airport['icao'] or airport['iata']):
                votes[field].append(((leg.icao, leg.start), airport['icao'], airport['iata']))
    return {field:agreed_airport(observations) for field, observations in votes.items()}, cacheable


def archive_index(payload, day, direction, now):
    if payload is None or 'coverage' in payload and not in_coverage(payload['coverage'], day):
        return {'failure':'coverage'}
    rows = payload.get('flights')
    if (not isinstance(rows, list) or payload.get('date', day) != day
            or payload.get('type', direction) != direction):
        raise ValueError('Invalid airport flight history')
    legs = []
    for row in rows:
        try:
            legs.append(asdict(observed_leg(row, None, now)))
        except ValueError:
            continue
    if rows and not legs:
        raise ValueError('No valid observed legs in airport flight history')
    return {'legs':legs}


def airport_leg_summary(direction, leg):
    return {'icao':leg.icao, 'start':leg.start, 'callsign':leg.callsign, 'origin':leg.origin,
        'destination':leg.destination, 'direction':direction,
        'eventTime':leg.arrival if direction == 'arrival' else leg.departure}


def completed_result(field, result, reason=None, retryable=False):
    return {field:result, **({'reason':reason} if reason else {}), **({'retryable':True} if retryable else {})}


def trace_points(payload, aircraft, day):
    if payload is None:
        return []
    icao = label(payload.get('icao'))
    base, trace = number(payload.get('timestamp')), payload.get('trace')
    if not icao or icao.lower() != aircraft or base is None or not isinstance(trace, list):
        raise ValueError('Invalid aircraft trace')
    midnight = datetime.combine(day, datetime.min.time(), timezone.utc).timestamp()
    points = {}
    for row in trace:
        if not isinstance(row, list) or len(row) < 4:
            continue
        offset, lat, lon = number(row[0]), coordinate(row[1], 90), coordinate(row[2], 180)
        if offset is None or offset < 0 or lat is None or lon is None:
            continue
        timestamp = round(base + offset, 3)
        if not midnight <= timestamp < midnight + 86400:
            continue
        altitude = 0 if row[3] == 'ground' else number(row[3])
        if altitude is not None and not -10000 <= altitude <= 250000:
            altitude = None
        flags = row[6] if len(row) > 6 and type(row[6]) is int else 0
        previous = points.get(timestamp)
        if previous is None or previous['altitude_ft'] is None and altitude is not None:
            points[timestamp] = {'time':timestamp, 'lat':lat, 'lon':lon, 'altitude_ft':altitude, 'estimated':False}
            if previous and previous.get('gapBefore'):
                points[timestamp]['gapBefore'] = True
        if flags & (TRACE_STALE | TRACE_LEG_START):
            points[timestamp]['gapBefore'] = True
    return sorted(points.values(), key=lambda point: point['time'])


class CompletedJourneyService:
    def __init__(self, client, api_key, clock=time.time, redis=None):
        self.client, self.api_key, self.clock = client, api_key, clock
        self.cache = JourneyCache(clock, redis, api_key, daily_limit=100, provider='flyitalyadsb', rate_limit=6, window_seconds=60)

    async def fetch(self, path, **params):
        await self.cache.reserve()
        async with asyncio.timeout(5):
            async with self.client.stream('GET', FLYITALY_API_URL + path, params=params,
                    headers={'X-Api-Key':self.api_key}, follow_redirects=False) as response:
                if response.status_code in (401, 403):
                    await self.cache.put('access-denied', {'denied':True}, 900)
                    raise JourneyAccessDenied()
                if response.status_code == 429:
                    await self.cache.pause(retry_after_seconds(response))
                    raise CacheLimited()
                if response.status_code == 404:
                    return None
                response.raise_for_status()
                return await read_journey_payload(response)

    async def flight_history(self, callsign, today):
        key = f'flights:{callsign}:{today}'
        cached = await self.cache.get(key)
        if cached is None:
            if await self.cache.claim(key):
                try:
                    payload = await self.fetch(f'/flights/callsign/{callsign}', days=HISTORY_DAYS)
                    if payload is None or not isinstance(payload.get('flights'), list) or not isinstance(payload.get('coverage'), dict):
                        raise ValueError('Invalid callsign flight history')
                    cached = {field:payload[field] for field in ('callsign', 'flights', 'coverage') if field in payload}
                except JourneyAccessDenied:
                    cached = {'failure':'denied'}
                except CacheLimited:
                    cached = {'failure':'limited'}
                except TRANSIENT_ERRORS:
                    cached = {'failure':'unavailable'}
                await self.cache.put(key, cached, REFRESH_SECONDS)
            else:
                cached = await self.wait_for_cached(key)
        if not cached or cached.get('failure') == 'unavailable':
            return None
        if cached.get('failure') == 'denied':
            raise JourneyAccessDenied()
        if cached.get('failure') == 'limited':
            raise CacheLimited()
        return cached

    async def wait_for_cached(self, key):
        for delay in (0, .15, .45, 1.2, 3.2):
            if delay:
                await asyncio.sleep(delay)
            if (cached := await self.cache.get(key)) is not None:
                return cached
        return None

    async def usual(self, callsign):
        now = self.clock()
        today = utc_day(now)
        key = f'usual:{callsign}:{today}'
        airports = UNKNOWN_AIRPORTS
        try:
            cached = await self.cache.get(key)
            if cached is not None:
                return cached
            history = await self.flight_history(callsign, today)
            if history is not None:
                airports, cacheable = usual_airports(history, callsign, today, now)
                if cacheable:
                    await self.cache.put(key, airports, USUAL_CACHE_SECONDS)
        except (JourneyAccessDenied, CacheLimited, CacheUnavailable, *TRANSIENT_ERRORS):
            pass
        return airports

    async def lookup(self, callsign, day, today):
        key = f'journey:{callsign}:{day}'
        try:
            cached = await self.cache.get(key)
            if cached is not None:
                return cached
            history = await self.flight_history(callsign, today)
            if history is None:
                return empty(UNAVAILABLE, retryable=True)
            day_text = day.isoformat()
            if not in_coverage(history['coverage'], day_text):
                return empty(COVERAGE, retryable=True)
            rows = [row for row in history['flights'] if isinstance(row, dict) and row.get('day') == day_text
                and isinstance(row.get('callsign'), str) and normalized_callsign(row['callsign']) == callsign]
            if not rows:
                return empty('No matching flight was observed by FlyItalyADSB on this UTC date.')
            if len(rows) != 1:
                return empty('More than one flight matches this callsign and UTC date.')
            leg = observed_leg(rows[0], day, self.clock())
            return await self.replay(key, callsign, leg, day, today)
        except JourneyAccessDenied:
            return empty(DISABLED)
        except CacheLimited:
            return empty(LIMITED, retryable=True)
        except (CacheUnavailable, *TRANSIENT_ERRORS):
            return empty(UNAVAILABLE, retryable=True)

    async def airport_index(self, event_day, direction):
        day = event_day.isoformat()
        kind = direction + 's'
        key = f'airport:WSSS:{day}:{kind}'
        try:
            cached = await self.cache.get(key)
            if cached is not None:
                return cached
            if not await self.cache.claim(key):
                return await self.wait_for_cached(key) or {'failure':'unavailable'}
            try:
                payload = await self.fetch('/flights/airport/WSSS', date=day, type=kind)
                index = archive_index(payload, day, kind, self.clock())
            except JourneyAccessDenied:
                index = {'failure':'denied'}
            except CacheLimited:
                index = {'failure':'limited'}
            except TRANSIENT_ERRORS:
                index = {'failure':'unavailable'}
            await self.cache.put(key, index, REFRESH_SECONDS if 'failure' in index else 6 * 3600)
            return index
        except CacheUnavailable:
            return {'failure':'unavailable'}

    async def archive(self, day, today):
        # The airport index uses the Changi event date. Observed departures start at Changi,
        # while an arrival within MAX_LEG_SECONDS can occur up to two UTC dates later.
        days_ago = (today - day).days
        last_offset = (MAX_LEG_SECONDS + 86399) // 86400
        lookups = [(day, 'departure')] + [
            (day + timedelta(days=offset), 'arrival') for offset in range(min(days_ago, last_offset + 1))]
        indexes = await asyncio.gather(*(self.airport_index(*lookup) for lookup in lookups))
        legs, missing = {}, set()
        selected_day_available = False
        for (event_day, direction), index in zip(lookups, indexes):
            if 'failure' in index:
                missing.add(direction + 's')
                continue
            selected_day_available |= event_day == day
            for row in index['legs']:
                leg = ObservedLeg(**row)
                if utc_day(leg.start) == day:
                    legs.setdefault((direction, leg.icao, leg.start), (direction, leg))
        if not selected_day_available and not legs:
            failures = {index['failure'] for index in indexes[:2]}
            if 'denied' in failures:
                return AirportArchive(None, DISABLED)
            if failures == {'coverage'}:
                return AirportArchive(None, COVERAGE, True)
            return AirportArchive(None, LIMITED if 'limited' in failures else UNAVAILABLE, True)
        notices = []
        if missing:
            notices.append(f"Some FlyItalyADSB {' and '.join(sorted(missing))} are unavailable for this search.")
        if days_ago <= last_offset:
            notices.append('Some Changi arrivals may appear after the next FlyItalyADSB UTC archive update.')
        return AirportArchive(list(legs.values()), ' '.join(notices) or None, bool(notices))

    async def list_legs(self, day, today):
        archive = await self.archive(day, today)
        legs = None if archive.legs is None else [
            airport_leg_summary(direction, leg) for direction, leg in archive.legs]
        if legs is not None:
            legs.sort(key=lambda leg: leg['eventTime'] or 0, reverse=True)
        return completed_result('legs', legs, archive.reason, archive.retryable)

    async def lookup_leg(self, icao, start, day, today):
        key = f'journey:leg:{icao}:{start}'
        try:
            cached = await self.cache.get(key)
            if cached is not None:
                return cached
            archive = await self.archive(day, today)
            leg = next((leg for _, leg in archive.legs or () if (leg.icao, leg.start) == (icao, start)), None)
            if leg is None:
                return empty(archive.reason or 'No matching Changi flight was observed by FlyItalyADSB on this UTC date.',
                    retryable=archive.retryable)
            return await self.replay(key, leg.callsign or icao.upper(), leg, day, today)
        except (CacheUnavailable, *TRANSIENT_ERRORS):
            return empty(UNAVAILABLE, retryable=True)

    async def replay(self, key, callsign, leg, day, today):
        token = uuid.uuid4().hex
        if not await self.cache.claim(key, token):
            return await self.cache.get(key) or empty(UNAVAILABLE, retryable=True)
        result, ttl = await self.journey(callsign, leg, day, today)
        if ttl is None:
            await self.cache.release(key, token)
        else:
            await self.cache.put(key, result, ttl)
        return result

    async def leg_samples(self, leg, day, today):
        key = f'trace:{leg.icao}:{day}'
        cached = await self.cache.get(key)
        if cached is None:
            payload = await self.fetch(f'/history/{leg.icao}/{day}')
            points = trace_points(payload, leg.icao, day)
            if day < today and 0 < len(points) <= TRACE_CACHE_POINTS:
                try:
                    await self.cache.put(key, {'points':points}, REFRESH_SECONDS)
                except CacheUnavailable:
                    pass
        else:
            points = cached['points']
        return [point for point in points if leg.start <= point['time'] <= leg.end]

    async def journey(self, callsign, leg, day, today):
        points, notices = [], []
        track_incomplete = retryable = limited = False
        end_day = utc_day(leg.end)
        for offset in range((end_day - day).days + 1):
            trace_day = day + timedelta(days=offset)
            try:
                samples = await self.leg_samples(leg, trace_day, today)
            except CacheLimited:
                limited = retryable = True
                break
            except JourneyAccessDenied:
                track_incomplete = retryable = True
                break
            except TRANSIENT_ERRORS:
                track_incomplete = retryable = True
                continue
            points.extend(samples)
            if not samples:
                track_incomplete = True
                retryable |= trace_day == today
        if leg.origin is None or leg.departure is None:
            notices.append('FlyItalyADSB did not observe the departure airport or time.')
        if leg.destination is None or leg.arrival is None:
            notices.append('FlyItalyADSB did not observe the arrival airport or time.')
        if limited:
            notices.append(LIMITED)
        if track_incomplete:
            notices.append('Some track positions are unavailable.' if points else 'Track positions are unavailable.')
        result = {'journey':{'id':f'flyitaly:{callsign}:{leg.icao}:{leg.start}', 'callsign':callsign,
            'status':'completed', 'source':'FlyItalyADSB', 'origin':leg.origin, 'destination':leg.destination,
            'departureTime':leg.departure, 'arrivalTime':leg.arrival, 'points':points}}
        if notices:
            result['reason'] = ' '.join(notices)
        if retryable:
            result['retryable'] = True
        if limited:
            return result, None
        return result, REFRESH_SECONDS if retryable or end_day == today else 6 * 3600


async def completed_journey_response(request: Request, settings, service, clock=time.time):
    params = request.query_params
    by_callsign = 'callsign' in params
    by_leg = 'icao' in params or 'start' in params
    field = 'journey' if by_callsign or by_leg else 'legs'
    accepted = {'date', 'callsign'} if by_callsign else {'date', 'icao', 'start'} if by_leg else {'date'}
    if not settings.flyitaly_enabled or not settings.flyitaly_api_key or service is None:
        result = completed_result(field, None, DISABLED)
    else:
        callsign = params.get('callsign', '').strip().upper()
        icao = params.get('icao', '').strip().lower()
        raw_start = params.get('start', '')
        raw_date = params.get('date', '')
        today = utc_day(clock())
        try:
            day = date.fromisoformat(raw_date) if DATE.fullmatch(raw_date) else None
        except ValueError:
            day = None
        if (day is None or set(params) != accepted or any(len(params.getlist(key)) != 1 for key in params)
                or by_callsign and not CALLSIGN.fullmatch(callsign)):
            reason = 'A valid callsign and UTC date (YYYY-MM-DD) are required.' if by_callsign else (
                'A valid UTC date (YYYY-MM-DD) and leg identity are required.' if by_leg else
                'A valid UTC date (YYYY-MM-DD) is required.')
            result = completed_result(field, None, reason)
        elif not 1 <= (today - day).days <= HISTORY_DAYS:
            result = completed_result(field, None, 'Choose one of the seven previous UTC dates.')
        else:
            try:
                async with asyncio.timeout(24):
                    if by_callsign:
                        result = await service.lookup(callsign, day, today)
                    elif by_leg:
                        midnight = int(datetime.combine(day, datetime.min.time(), timezone.utc).timestamp())
                        start = int(raw_start) if TIMESTAMP.fullmatch(raw_start) else 0
                        if HEX.fullmatch(icao) and 0 < start and midnight <= start < midnight + 86400:
                            result = await service.lookup_leg(icao, start, day, today)
                        else:
                            result = empty('A valid aircraft address and leg start time for this UTC date are required.')
                    else:
                        result = await service.list_legs(day, today)
            except TimeoutError:
                result = completed_result(field, None, UNAVAILABLE, True)
    return JSONResponse(result, headers={'Cache-Control':'no-store'})


async def usual_journey_response(request: Request, settings, service):
    params = request.query_params
    callsign = normalized_callsign(params.get('callsign', ''))
    if set(params) != {'callsign'} or len(params.getlist('callsign')) != 1 or not CALLSIGN.fullmatch(callsign):
        callsign = ''
    airports = UNKNOWN_AIRPORTS
    if callsign and settings.flyitaly_enabled and settings.flyitaly_api_key and service is not None:
        try:
            async with asyncio.timeout(24):
                airports = await service.usual(callsign)
        except TimeoutError:
            pass
    return JSONResponse({'callsign':callsign, **airports}, headers={'Cache-Control':'no-store'})
