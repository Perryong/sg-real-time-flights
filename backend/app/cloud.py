"""On-demand cloud snapshots. No background collector or local persistence."""
from collections import OrderedDict
import asyncio
import math
import os
import time
import httpx
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from .cloud_cache import RedisCache, CacheLimited, CacheUnavailable
from .combined import CombinedProvider
from .regions import MALAYSIA_AIRPORTS, REGIONS
from .geocoding import router as geocoding_router
from .weather import router as weather_router
from .config import Settings
from .contracts import Observation, SourceStatus, Track, Snapshot, PhaseEstimate, MovementSummary
from .movements import day_bounds
from .provider import FLYITALY_API_URL, AdsbFiProvider, FlyItalyProvider, ProviderError
from .completed_journey import CompletedJourneyService, completed_journey_response, usual_journey_response
from .service import FeedService
from .journey import JourneyAccessDenied, JourneyCache, JourneyService, find_observation, journey_response


class MalaysiaAircraftProvider(FlyItalyProvider):
    def __init__(self, client, api_key, clock, cache):
        super().__init__(client, api_key, clock)
        self.budget = JourneyCache(clock, cache, api_key, provider='malaysia-aircraft',
                                   daily_limit=2880, rate_limit=16, window_seconds=60)

    async def fetch(self):
        try:
            await self.budget.reserve()
        except CacheLimited:
            raise ProviderError('quota_exhausted', retry_after=60) from None
        except JourneyAccessDenied:
            raise ProviderError('access_denied', retry_after=60) from None
        try:
            return await super().fetch()
        except ProviderError as error:
            if error.pause:
                await self.budget.put('access-denied', {'denied': True}, 900)
            elif error.code == '429':
                await self.budget.pause(max(60, math.ceil(error.retry_after or 60)))
            raise


class CloudFeed:
    def __init__(self, cache, client, settings, clock=time.time, providers=None, region="singapore"):
        self.cache, self.client, self.settings, self.clock = cache, client, settings, clock
        self.providers = providers
        self.region = region

    def render(self, frame):
        snapshot = Snapshot.model_validate(frame)
        now = self.clock()
        counts = snapshot.status.movements
        if counts is not None:
            day,start,_ = day_bounds(now)
            if counts.day != day:
                counts = MovementSummary(day=day,available=counts.available)
                snapshot.status.movements = counts
            counts.unmonitored_seconds = max(0,now-start-counts.observed_seconds)
        snapshot.tracks = [t for t in snapshot.tracks
            if 0 <= now-(t.latest.position_time or t.latest.receipt_time) <= 120]
        for track in snapshot.tracks:
            if track.latest.position_time is None or now-track.latest.position_time>20:
                track.phase = PhaseEstimate(reasons=['Position is delayed, stale or has unknown timing'])
        for source in snapshot.status.sources.values():
            if source.enabled and source.state not in ('paused','waiting') and (source.last_success is None or now-source.last_success>60):
                source.state='unavailable'
        active = [s for s in snapshot.status.sources.values() if s.enabled]
        available = any(s.last_success is not None and now-s.last_success<=60 for s in active)
        snapshot.status.upstream_state = 'unavailable' if not available else 'healthy' if all(s.state=='healthy' for s in active) else 'degraded'
        return snapshot

    async def snapshot(self, viewer):
        claim = await self.cache.claim(viewer)
        previous = claim.state or {}
        if not claim.token:
            if not previous.get('snapshot'): raise CacheUnavailable()
            return self.render(previous['snapshot'])
        if self.providers is not None:
            primary, regional = self.providers
        else:
            primary = AdsbFiProvider(self.client, self.clock) if self.region == 'singapore' else None
            regional = None
            if self.settings.flyitaly_enabled:
                args = (self.client, self.settings.flyitaly_api_key, self.clock)
                regional = (MalaysiaAircraftProvider(*args, self.cache) if self.region in MALAYSIA_AIRPORTS
                            else FlyItalyProvider(*args))
                lat, lon, radius = REGIONS[self.region]
                regional.URL = f'{FLYITALY_API_URL}/lat/{lat}/lon/{lon}/dist/{radius}?with=route'
        checkpoint_lock = asyncio.Lock()
        reserved = {}
        async def checkpoint():
            async with checkpoint_lock:
                await self.cache.checkpoint(claim.token, {**previous,
                    'sources':{k:{**v.model_dump(mode='json'), **({'next_retry':reserved[k]} if k in reserved else {})} for k,v in provider.sources.items()},
                    'observations':{k:[o.model_dump(mode='json') for o in v] for k,v in provider.cache.items()},
                    'failures':dict(provider.failures)})
        class DurableProvider(CombinedProvider):
            async def _poll(inner, name):
                source = inner.sources[name]
                deadline = source.next_retry
                # Reserve before I/O: a crash cannot restart an in-flight poll.
                source.next_retry = self.clock()+300
                reserved[name] = source.next_retry
                await checkpoint()
                source.next_retry = deadline
                await super()._poll(name)
                reserved.pop(name,None)
                # Persist denial/retry outcomes before unrelated source/render work.
                await checkpoint()
        provider = DurableProvider(primary, clock=self.clock, primary_interval=15, regional=regional)
        # Restore retry deadlines even when every source failed; a new instance
        # must not reset a provider's denial, quota pause, or Retry-After.
        for name, source in previous.get('sources', {}).items():
            if provider.providers.get(name) is not None:
                provider.sources[name] = SourceStatus.model_validate(source)
                provider.cache[name] = [Observation.model_validate(o) for o in previous.get('observations',{}).get(name,[])]
                provider.failures[name] = previous.get('failures',{}).get(name,0)
        feed = FeedService(Settings(live_enabled=True, movement_db=':memory:'), provider, self.clock)
        try:
            if 'movements' in previous:
                feed.movements.restore_state(previous['movements'])
            elif previous.get('snapshot',{}).get('status',{}).get('movements') is not None:
                raise ValueError('Saved movement ledger missing')
            if previous.get('snapshot'):
                old = Snapshot.model_validate(previous['snapshot'])
                if 'movements' in previous:
                    restored = feed.movements.summary(old.server_time)
                    if old.status.movements is None or restored.model_dump(exclude={'unmonitored_seconds'}) != old.status.movements.model_dump(exclude={'unmonitored_seconds'}):
                        raise ValueError('Saved movement ledger disagrees with snapshot')
                feed.epoch, feed.sequence = old.epoch, old.sequence
                feed.store.tracks = OrderedDict((t.id,t) for t in old.tracks)
            await feed.poll_once()
            while provider.pending:
                await feed.poll_once()
            frame = feed.snapshot()
            frame.status.movements = feed.movements.summary(frame.server_time)
            frame.status.collection_mode = 'on_demand'
            if self.region!='singapore':
                frame.status.movements=None
                for track in frame.tracks:
                    track.phase=PhaseEstimate(phase='airborne' if track.latest.ground is False else 'unknown',reasons=['Regional view; Changi phase inference does not apply'])
            frame.status.message = ('Shared updates while viewing · daily detected counts have partial coverage' if self.region=='singapore' else 'Regional updates while viewing · coverage depends on receivers')
            for track in frame.tracks:
                track.history = track.history[-12:]
            state = {'snapshot':frame.model_dump(mode='json'),
                'sources':{k:v.model_dump(mode='json') for k,v in provider.sources.items()},
                'observations':{k:[o.model_dump(mode='json') for o in v] for k,v in provider.cache.items()},
                'failures':provider.failures,
                **({'movements':feed.movements.export_state()} if self.region=='singapore' else {})}
            if not await self.cache.publish(claim.token,state): raise CacheUnavailable()
            return self.render(state['snapshot'])
        finally:
            await provider.close()
            feed.movements.close()


def create_cloud_app(settings=None):
    app = FastAPI(title='Changi Observatory cloud feed')
    app.add_middleware(CORSMiddleware,allow_origins=['https://perryong.github.io','http://127.0.0.1:4177'],
        allow_methods=['GET','POST'],allow_headers=['Content-Type'], expose_headers=['Retry-After','X-Response-Time','Age'])
    app.include_router(geocoding_router)
    app.include_router(weather_router)

    def journey_redis(client):
        return RedisCache(client,os.getenv('KV_REST_API_URL',os.getenv('UPSTASH_REDIS_REST_URL','')),
            os.getenv('KV_REST_API_TOKEN',os.getenv('UPSTASH_REDIS_REST_TOKEN','')),
            prefix='changi:cloud:'+os.getenv('CLOUD_CACHE_VERSION','v1'))

    @app.get('/api/health')
    def health():
        return {'ok':True,'collection_mode':'on_demand','refresh_seconds':15,'durable_counts':True}

    @app.get('/api/journey')
    async def journey(request: Request):
        config = settings or Settings.from_env()
        async with httpx.AsyncClient(follow_redirects=False) as client:
            cache = journey_redis(client)
            async def observed(callsign, hex_id, observed_at):
                saved = cache.decode(await cache.command('GET', cache.prefix + ':snapshot'))
                tracks = Snapshot.model_validate(saved['snapshot']).tracks if saved and 'snapshot' in saved else []
                return find_observation(tracks, callsign, hex_id, observed_at)
            journeys = JourneyCache(redis=cache, api_key=config.aeroapi_api_key, daily_limit=config.aeroapi_daily_request_limit)
            service = JourneyService(client, config.aeroapi_api_key, journeys)
            return await journey_response(request, config, service, observed)

    @app.get('/api/journey/completed')
    async def completed_journey(request: Request):
        config = settings or Settings.from_env()
        async with httpx.AsyncClient(follow_redirects=False) as client:
            service = CompletedJourneyService(client, config.flyitaly_api_key, redis=journey_redis(client))
            return await completed_journey_response(request, config, service)

    @app.get('/api/journey/usual')
    async def usual_journey(request: Request):
        config = settings or Settings.from_env()
        async with httpx.AsyncClient(follow_redirects=False) as client:
            service = CompletedJourneyService(client, config.flyitaly_api_key, redis=journey_redis(client))
            return await usual_journey_response(request, config, service)

    @app.get('/api/aircraft')
    async def aircraft(request:Request):
        region=request.query_params.get('region','singapore')
        if region not in REGIONS or any(k!='region' for k in request.query_params) or len(request.query_params.getlist('region'))>1:
            return JSONResponse({'error':'Choose a supported region'},status_code=400)
        config = settings or Settings.from_env()
        if not config.live_enabled:
            return JSONResponse({'error':'Live data is not enabled'},status_code=503,headers={'Retry-After':'60'})
        if region!='singapore' and not config.flyitaly_enabled:
            return JSONResponse({'error':'Regional source is not configured'},status_code=503,headers={'Retry-After':'60'})
        # Vercel overwrites x-vercel-forwarded-for. Ignore caller-supplied generic XFF.
        viewer = request.headers.get('x-vercel-forwarded-for') if os.getenv('VERCEL') else request.client.host if request.client else 'unknown'
        async with httpx.AsyncClient(follow_redirects=False) as client:
            prefix='changi:cloud:'+os.getenv('CLOUD_CACHE_VERSION','v1')
            cache = RedisCache(client,os.getenv('KV_REST_API_URL',os.getenv('UPSTASH_REDIS_REST_URL','')),
                os.getenv('KV_REST_API_TOKEN',os.getenv('UPSTASH_REDIS_REST_TOKEN','')),
                prefix=prefix if region=='singapore' else prefix+':region:'+region,rate_prefix=prefix)
            try:
                snapshot = await CloudFeed(cache,client,config,region=region).snapshot(viewer or 'unknown')
                return JSONResponse(snapshot.model_dump(mode='json'),headers={
                    'Cache-Control':'no-store',
                    'X-Response-Time':str(time.time()),
                    'Vercel-CDN-Cache-Control':'public, s-maxage=5',
                })
            except CacheLimited:
                return JSONResponse({'error':'Request limit reached; retry shortly'},status_code=429,
                    headers={'Retry-After':'60','Cache-Control':'no-store'})
            except (CacheUnavailable, ValueError):
                return JSONResponse({'error':'Shared feed temporarily unavailable'},status_code=503,
                    headers={'Retry-After':'60','Cache-Control':'no-store'})
    return app

app = create_cloud_app()
