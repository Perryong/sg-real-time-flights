# Tracker reference

For the demo and the local installation steps, see the [project README](../README.md).

## Local servers

After installing the dependencies, you can run the two services in separate terminals. Run all commands from the repository root unless a command changes the directory. If you created a local `.env`, add `--env-file .env` to the backend command.

```sh
.venv/bin/python -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8017
npm --prefix frontend run dev
```

For a production bundle locally, keep the backend running, then:

```sh
npm --prefix frontend run build
npm --prefix frontend run preview
```

Preview serves http://127.0.0.1:4177 and proxies `/api` and `/ws` to port 8017. Do not run multiple backend workers: each process would own an upstream poller. Hosted live traffic requires a separate HTTPS/WSS backend and explicit origin configuration; see the GitHub Pages section below.

## GitHub Pages

Public site: https://perryong.github.io/sg-real-time-flights/

GitHub Pages serves the Cesium interface, airport geometry and an explicitly synthetic demo. The live backend runs on **Vercel Hobby**, with **Upstash Redis Free** for shared snapshots and request coordination. Your Mac is not required for the hosted tracker.

The browser fetches live snapshots every 15 seconds while the tab is visible. Hidden tabs pause requests. This is on-demand viewing, not continuous collection. Daily detected landing/takeoff counts persist in the shared cloud state, but new events are collected only while someone views the tracker. Hidden or closed browsers do not trigger collection. Positions keep their provider timestamps, and stale or unavailable feeds never switch to synthetic data. Cesium 3D, aircraft selection, source attribution and historical route labels remain available.

### Free cloud deployment

Project: `perrymikes-projects/sg-changi-feed-test` (the name is retained from the compatibility test). Backend: `https://sg-changi-feed-test.vercel.app`. Database: `changi-flight-cache`, Singapore, plan `free`, `autoUpgrade=false`, `prodPack=false`. Do not enable paid upgrades. Upstash Free includes 500,000 commands and 10 GB transfer per month at setup time; Vercel Hobby quotas also apply across your account. Free quotas are finite: exhaustion can temporarily stop live updates. No daemon, scheduled collector or paid plan is configured.

`deploy/vercel/package.py` exports only allowlisted public source into a temporary folder. Deploy that folder with Vercel CLI; never upload the repository root, `.env`, private runtime database, downloaded cloud environment files or credentials. The deployment uses Python 3.13, the Singapore runtime region and a 30-second maximum request duration. `backend/app/cloud.py` is the cloud application; the existing `backend/app/main.py` remains the local WebSocket server.

Required private Vercel production variables: `FLYITALYADSB_API_KEY`, `KV_REST_API_URL`, `KV_REST_API_TOKEN`. The Upstash integration supplies Redis credentials. Set `LIVE_ENABLED=true`, `ADSBFI_PERSONAL_USE=true`, and `FLYITALYADSB_ENABLED=true`. OpenSky remains disabled. Store secrets through Vercel's environment settings or private stdin, never source files or frontend variables.

GitHub Actions variables are public configuration only:
- `LIVE_BACKEND_URL=https://sg-changi-feed-test.vercel.app`
- `LIVE_TRANSPORT=http`

The Pages workflow builds both into the frontend. After changing either, rerun **Publish Changi Observatory**. For local WebSockets, leave `VITE_LIVE_TRANSPORT` unset.

### Shared cache and limits

Redis atomically grants one 35-second refresh lease across all server instances. A successful refresh is shared for 15 seconds; Vercel CDN can additionally reuse its HTTP response for five seconds. ADSB.fi polling is limited to at most one request every 15 seconds, FlyItalyADSB to one every 30 seconds, regardless of viewer count. Providers' retry deadlines and access-denial pauses survive instance restarts. A conservative five-minute reservation protects in-flight provider attempts if a refresh crashes.

Origin requests have fixed-minute limits of eight per hashed viewer address and 60 globally. Throttled viewers do not consume the remaining global allowance; CDN hits do not reach these counters. Errors return `Retry-After: 60`. The browser preserves retry delays across tab switches. This is a personal-use quota guard, not unlimited traffic capacity. If Redis is unavailable, the backend fails closed instead of querying providers without coordination.

The shared state contains compressed observations and up to 12 history samples per track. There is no durable local database on Vercel. Each refresh restores the minimal movement ledger into memory and commits it with the snapshot under the same Redis lease, without extra Redis requests. Saved events and coverage survive new instances and browser closure; cache hits never increment counts. Ledger retention is seven Singapore calendar days, pruned during refresh. Expired leases cannot publish totals. A separate response-time header plus CDN age corrects browser clock skew without making old positions look fresh.

### Recovery and local fallback

A provider 401/403 pause is intentionally persistent. Correct the credentials first, then set `CLOUD_CACHE_VERSION` to a new value (for example `v2`) and redeploy to start an isolated cache namespace. This resets cached tracks, retry state and saved daily movement counts; preserve the old namespace if its counters are needed, and never present a reset as complete daily coverage; do not use it to bypass a provider's access denial or quota. Old state can be removed later from this application's Redis namespace only. For exhausted free quotas, wait for the service's quota reset rather than upgrading automatically.

The previous Mac LaunchAgents (`com.changi-observatory.backend` and `com.changi-observatory.tunnel`) are retained as a local fallback and disabled after cloud verification. Their private logs and `.env` remain on the Mac. To run locally, use `scripts/dev.sh`. Restarting the old Cloudflare tunnel changes its temporary hostname and does not update the hosted tracker automatically.

## Flight journeys

Select an aircraft from the list or map. **Fit journey** frames its available track. Tap the altitude chart or step through it with the slider to locate a timestamp on the map. The chart uses feet and Singapore time. Breaks mark provider-reported gaps, intervals over 15 minutes, and estimated positions. A missing altitude leaves a break in the altitude profile.

Open **Completed flights** and choose one of the previous seven UTC dates to browse Singapore Changi arrivals and departures. The archive groups flights by the UTC date the flight started. Select a leg to see its observed route and altitude history. FlyItalyADSB reconstructs flight legs from receiver observations. Airports and timestamps describe what receivers observed. Coverage can start after takeoff, end on approach, or have gaps along the route. **Usual route** in the live aircraft list describes the callsign's recent history. Today's intended destination can still be unknown. [FlyItalyADSB flight history](https://flyitalyadsb.com/data/api/docs/endpoints/)

The Vercel endpoint `/api/journey/completed` uses the existing private `FLYITALYADSB_API_KEY`. A date search can request up to four airport lists, including later arrival dates for flights that cross midnight. Selecting a leg then requests its track for each UTC day it spans. Reopening a cached completed result requires no provider calls. Archive lookups share a limit of six upstream requests per minute and 100 per UTC day. The endpoint adapts FlyItalyADSB data for the journey map and altitude chart under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). [Provider attribution and licence](https://flyitalyadsb.com/data/api/docs/commercial-use/)

The regional feed supplies recent observations for each selection. For aircraft discovered in Singapore airspace, the optional FlightAware integration matches the observation to a dated leg. While the tab is visible, the selected leg refreshes every five minutes in regional coverage and every 30 minutes after it leaves, through arrival. Clear the selection to stop tracking it. The details identify a confirmed diversion when the provider supplies both airport records.

Enable the integration on the API server with `AEROAPI_API_KEY`, `AEROAPI_ENABLED=true` and `AEROAPI_USE_CONFIRMED=true` after obtaining permission for mixed-provider public display. Vercel also uses the shared Redis instance configured for the traffic feed. The adapter accepts recent aircraft selections and signed refreshes for up to 48 hours. The default cap of 100 upstream requests per UTC day is shared across viewers. An operator can adjust it with `AEROAPI_DAILY_REQUEST_LIMIT`. The adapter also limits requests to four per second. Local development applies those limits per server process.

An uncached successful opening, airborne refresh, or final arrival check each uses one flight lookup and one track request. At one result set per endpoint the listed usage fee is US$0.017 per pair, or US$0.051 for an opening, one refresh and completion. Cache hits require no provider query. These figures exclude subscription minimums. The automated tests replay an open-data flight and incur no AeroAPI charge. [AeroAPI pricing](https://www.flightaware.com/commercial/aeroapi/) · [Archive provenance and gaps](../tests/fixtures/journeys/README.md)

## Likely arrivals, departures and historical routes

In Singapore Live, the Traffic panel shows **Nearby traffic**, **Likely arrivals** and **Likely departures**. Nearby traffic opens by default and shows regional aircraft, including overflights. The map and list use the same filters for these views, including flight search and the Airborne toggle. Selecting a row highlights the aircraft on the map. Flight rows and selected details show the usual route when supplied by FlyItalyADSB. `?with=route` adds historical route metadata to the existing 500 km request without an additional account, polling loop or paid plan. Route data is credited separately from the source supplying the newest position.

When the selected flight still has a missing airport, the sidebar can request FlyItalyADSB history for that callsign through `/api/journey/usual`. It checks departure and arrival separately across the previous seven UTC dates. An airport appears as **Usual departure** or **Usual arrival** when at least two distinct flights agree and no observation identifies a different airport for that endpoint. A missing observation leaves the other endpoint usable. Fields without enough evidence show **Unknown airport**. The lookup shares the completed-flight archive cache and request limits.

A likely inbound label requires a route ending at WSSS and a course within 60 degrees toward Changi. A likely outbound label requires a route starting at WSSS and a course within 60 degrees away. Both require a fresh (at most 20 seconds) airborne report, speed at least 30 m/s, matching callsign and route data retrieved within five minutes with an observation day within the last seven UTC days. Within 1 km of the airport centre or beyond 500 km, intent remains unknown. A turn, stale data or missing evidence can return a flight to unknown. Existing runway approach/climb estimates are separate.

These labels are not confirmed flight plans, destinations, airport arrival times or proof that a flight took off from Changi today. Callsigns can serve different routes. Historical route evidence cannot increase detected movement counters. Route metadata matches ICAO identity and callsign across sources, and updates cannot renew a position timestamp. Malformed, old or future route evidence is ignored. Demo is isolated from live route filters.

**Schedules & gates** links open Changi’s official arrivals/departures boards. No website credentials or private Changi service is copied into the application, and no schedule, gate, boarding status or exact ETA is fabricated.

## Backend Changi movement estimates

The backend estimates movements for the current Singapore calendar day. The estimates are available through the API. These are conservative estimates, not official airport totals or counts of all flights in Singapore. Two airborne reports followed by two ground reports, with deceleration and a moving ground position aligned near a Changi runway, support a landing. The reverse transition with repeated climb supports a takeoff. Each adjacent report must be at most 20 seconds apart and use the same identity, source and track session. Unknown ground states, overflights, taxiing and disappearing tracks do not count. Runway geometry remains provisional, and brief repeated detections are deduplicated.

Counts begin when this update starts collecting; earlier flights are not backfilled. Free-source ground coverage can be sparse, so zero detected movements does not mean no flights occurred. The API summary includes the monitoring start time, successful feed sampling intervals and unmonitored time since Singapore midnight. Gaps and failed feed periods are excluded from observed intervals. Cloud instances preserve continuity only for successive successful samples at most 20 seconds apart; local collector restarts break continuity; feed availability still does not guarantee aircraft coverage. The API rolls over its summary at Singapore midnight.

The cloud keeps minimal event identity/type/time, daily coverage and continuity timestamps in private shared Redis state. Only today’s aggregate counts are public. Summaries roll over at Singapore midnight, including cached responses, and display unmonitored time. Malformed saved ledger state makes a cloud refresh unavailable rather than silently resetting counts. There is no migration of historical Mac counts or backfill.

For the optional local collector, minimal event identity/type/time and daily coverage are stored in ignored `runtime/movements.sqlite3` on the Mac, retained for seven calendar days. No raw aircraft positions or credentials are stored in this database or published to GitHub; only today’s aggregate summary is served. Counts survive backend restarts. Set backend `MOVEMENT_DB_PATH` to change the storage location. Storage failure marks the API counts unavailable while the aircraft map continues. Demo/recorded playback never updates or displays live daily counts.

## Live configuration

Copy `.env.example` to `.env` if configuration is needed. `scripts/dev.sh` loads it only into the backend. No provider secret belongs in a `VITE_` variable.

The base feed uses [ADSB.fi](https://adsb.fi/) for personal, non-commercial use. Its [public API terms](https://github.com/adsbfi/opendata) require attribution and limit requests to one per second. No account or API key is required for this geographic endpoint. Do not use this configuration for a commercial service.

For your personal tracker, set these in `.env`, then start/restart the backend:

```dotenv
LIVE_ENABLED=true
ADSBFI_PERSONAL_USE=true
POLL_SECONDS=10
```

The fixed query is `https://opendata.adsb.fi/api/v3/lat/1.3644/lon/103.9915/dist/100`. The 100 NM (185.2 km) radius includes Singapore and surrounding Malaysian/Indonesian airspace. All usable reported aircraft positions are accepted; unknown callsigns and ground aircraft are not filtered out. One shared poller serves all browser clients with a five-second timeout, minimum ten-second polling, bounded retry/backoff, `Retry-After` handling, and an automatic pause for 401/403. An optional OpenSky ground supplement is described below; no arbitrary upstream URL proxy exists. The former Airplanes.live flags are no longer used.

ADSB.fi v3 `now` is converted explicitly from milliseconds to UTC seconds. `seen_pos`/`seen` are ages in seconds; missing or invalid timing stays unknown. Altitudes retain their reported references. Live identities with a valid ICAO address use `live:icao24:<hex>` across both sources; other identifiers remain provider-specific; synthetic identities remain separate. Observations are held only in bounded process memory, not written to an aircraft archive. Receiver coverage varies, especially on airport surfaces.

## Optional OpenSky ground supplement

The OpenSky adapter is integrated; continuous use remains **off pending clarification of OpenSky live-use permission**. The account credentials are configured privately on the original development machine. The source distribution contains only empty credential placeholders.

After permission is clarified, configure `OPENSKY_ENABLED=true`, `OPENSKY_USE_CONFIRMED=true`, `OPENSKY_CLIENT_ID` and `OPENSKY_CLIENT_SECRET` in the backend `.env`, then restart it. Keep the existing live and personal-use flags enabled. Never put credentials into frontend variables or commit `.env`. See [OpenSky API documentation](https://openskynetwork.github.io/opensky-api/rest.html) and [terms](https://opensky-network.org/about/terms-of-use).

One shared collector queries latitude 1.30–1.40, longitude 103.965–104.03 at most every 30 seconds (up to 2,880 small-area requests/day). OAuth tokens remain in process memory and renew before expiry. Each source has independent access-denial, rate-limit and retry handling; a ground-source failure does not stop ADSB.fi. Exhausted credits suspend OpenSky requests for a conservative 24 hours. Sources & accuracy shows its state, remaining credits and retry time.

Only `on_ground=true` reports with valid airport-area positions no more than 120 seconds old are accepted. Surface vehicles, obstacles, reserved categories and contacts with no aircraft-category information are excluded. This conservative filter can omit legitimate aircraft whose category is missing. Aircraft sharing an ICAO address appear once, using the newest reported position; ADSB.fi wins ties. Source changes reset interpolation history. Cesium and the All aircraft list display these observations using the same existing aircraft rendering, with source attribution in selected details.

This is **not a parked-aircraft inventory**. Aircraft with no transmitted/received position cannot be added reliably, and an on-ground report does not confirm a landing or a parking stand. No missing positions are invented.

## Optional FlyItalyADSB regional supplement

The free FlyItalyADSB adapter adds reported aircraft within 500 km of Changi while retaining the ADSB.fi inner 100 NM (185.2 km) feed and Cesium. The overview and ring show the maximum 500 km query area; availability still depends on receivers and enabled sources. Get a free key from [FlyItalyADSB](https://flyitalyadsb.com/data/api/), place `FLYITALYADSB_API_KEY` in the private backend `.env`, set `FLYITALYADSB_ENABLED=true`, and restart the backend. Existing live/personal-use settings remain required. Never put the key in a frontend variable or commit it.

One shared collector polls every 30 seconds (at most 89,280 requests over 31 days), within the published free allowance of 300,000 requests/month and 30/minute. The radius parameter uses kilometres; response timestamps use seconds. Source health and retry state appear in Sources & accuracy. The newest source position wins for each ICAO identity, and a source change resets interpolation history. Ground reports are included when available; no parked positions are inferred. Quota/access denials stop only this source; ADSB.fi continues.

Data attribution: [FlyItalyADSB](https://flyitalyadsb.com/), [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Live data stays in bounded memory and is not bundled in the source archive. This configuration is for the local tracker, not a redistributed real-time data service. [Provider terms](https://flyitalyadsb.com/terms/).

## Time and data integrity

Wire timestamps are UTC epoch seconds. The UI uses SGT for human-readable times. Source position time, provider response time, receipt time, scene lighting time and scenario time are separate.

- Position ages 0–20 seconds: fresh; >20–60: delayed; >60–120: stale; >120: lost. Missing/untrusted source time is unknown, never receipt-time freshness.
- Display buffer is ten seconds. Interpolation requires valid brackets no more than twenty seconds apart. Prediction is disabled in the UI; the pure display function supports a tested opt-in maximum of five seconds.
- Cached positions and heartbeats cannot renew observation age. Socket restarts acquire a new full snapshot, with connection/epoch/sequence checks against obsolete callbacks.
- Live store defaults to five minutes of history, a hard 301-sample cap per identity, and 1,000 identities. Lost tracks expire. Eviction and invalid-record counts are exposed.
- Phases are deterministic heuristic estimates with reasons, candidate runways, confidence and evidence times. Sparse/unknown ground coverage never confirms touchdown or takeoff. Synthetic tests demonstrate rule behavior, not real-world accuracy.

## Geometry, heights and attribution

The distributed viewer contains three runway pairs derived from **OurAirports (Unlicense)**, and **730 taxiway features / 26 building footprints from OpenStreetMap (ODbL)**. The exact source manifests and hashes live in `data/airport/manifest.json`. These are provisional community data. The authoritative CAAS coordinate/reuse gate remains unmet; no CAAS charts or copied tables are bundled, and runway operational availability remains unknown.

Terminal masses use source heights where available, otherwise clearly estimated heights. Terrain uses an ellipsoid fallback. Barometric/MSL/geometric heights are not equivalent; displayed aircraft height is approximate, raw values remain available, and model contact never supplies landing evidence. The generic aircraft is an original procedural GLB, not a verified model of each actual aircraft type.

Interactive map imagery: © OpenStreetMap contributors. The night palette is a local color adaptation of the same requested tiles. Browser caching is retained; no bulk tile downloads or prefetch. Tile availability is external. The source ZIP includes no map tiles. Required credits remain visible.

See [asset and source licenses](../assets/LICENSES.md), [geometry evidence](evidence/geometry.md) and [provider gate](evidence/provider-contract.md).

## Verification

```sh
.venv/bin/python -m pytest -q
npm --prefix frontend test
npm --prefix frontend run typecheck
npm --prefix frontend run build
# Start both services, then:
cd frontend
npx playwright install chromium
npm run test:e2e
cd ..
PYTHONPATH=. .venv/bin/python scripts/build_fixtures.py --check
.venv/bin/python scripts/verify_airport.py
```

Every pull request also builds Pages against a fixture API and checks passenger search, Singapore radar timing, both Malaysia wind views and aircraft sharing in a fresh browser. To run the hosted checks locally from the repository root:

```sh
cd frontend
npx playwright install chromium webkit
VITE_API_BASE_URL=https://changi-feed.test VITE_LIVE_TRANSPORT=http npm run build:pages
HOSTED_WEATHER_PAGES_TEST=1 npm run test:pages
cd ..
```

Load and scenario checks (synthetic; never poll upstream):

```sh
PYTHONPATH=. .venv/bin/python scripts/benchmark.py --clients 10 --duration 300
PYTHONPATH=. .venv/bin/python scripts/soak.py --duration 7200 --accelerated
# Omit --accelerated for a real-time backend soak.
npm --prefix frontend run preview
# In another terminal:
cd frontend
BENCH_CHANNEL=chrome node scripts/benchmark.mjs 300
# Omit BENCH_CHANNEL to use Playwright Chromium; record its actual renderer.
```

Measured locally: 100 synthetic aircraft averaged **59.47 actual rendered FPS** over five minutes in installed Chrome on Apple M5 Pro; ten ASGI clients received updates at **0.366 s p95**. These are configuration-specific synthetic measurements. The accelerated scenario soak does **not** establish two-hour wall-clock/browser reliability. Actual results and all unmet acceptance gates are listed in [release evidence](evidence/release.md). Vite reports a large Cesium chunk; the map is lazy-loaded so status and controls can load independently.

## Feature development with pstack

In GitHub Actions, open **Develop a feature with pstack**, select **Run workflow** on `main`, and enter a feature brief and an observable acceptance criterion. The default run produces a downloadable JSON preview containing the pinned pstack Feature playbook and the tracker verification instructions.

To request a PR, install pstack for the Cursor account or team that runs the cloud agent, grant Cursor Cloud Agents access to this repository, set the repository Actions secret `CURSOR_API_KEY`, and select **Launch a Cursor Cloud Agent**. Launch uses your Cursor plan. Keep credentials out of both input fields.

In Cursor you can also install pstack with `/add-plugin pstack`, run `/setup-pstack`, then use `/poteto-mode` with your brief and the `verify-changi` skill. With the project virtual environment active, the locked dependencies installed, Redis available and Playwright Chromium installed, run `sh scripts/verify-feature.sh` to reproduce the offline checks.

## Source archive

```sh
.venv/bin/python scripts/package.py
```

Produces `dist/changi-observatory-source.zip` with source, tests, fixtures, lockfiles, assets, configuration example, attribution and `goal.md`. It excludes credentials, chat attachments, dependency caches and build outputs. The archive must be verified by a clean unpack/install/build/start check before handoff.

## Troubleshooting

- **No live aircraft:** check both personal-use flags and the Sources & accuracy panel. A healthy feed can report no aircraft; receiver coverage is not guaranteed. Demo is a separate synthetic walkthrough.
- **Backend disconnected:** check port 8017 and browser/proxy origin settings. The app keeps aging existing positions rather than pretending a refresh occurred.
- **Map imagery unavailable:** airport geometry and traffic controls remain available; public OSM tile service has no SLA.
- **WebGL unavailable:** use the searchable traffic list/details; try a supported browser with hardware acceleration for the 3D map.
- **Model unavailable:** the app falls back to aircraft markers and shows a notice.
- **Port in use:** stop only your prior instance or adjust the dev ports, Vite proxy and `ALLOWED_ORIGINS` together. Do not kill unrelated services.

For exploration and education. **Not for navigation or operational decisions.**

## My location and sky view

**My spot** opens a session-only Singapore location pin. Choose **Drop pin**, then tap the map; **Cancel** or Escape leaves the existing pin intact. The allowed map rectangle includes Singapore and nearby coastal waters, not an authoritative national boundary. A postal lookup accepts exactly six digits (including leading zeroes), shows exact matching OneMap addresses, and retains the previous pin if lookup fails. Closing/reloading the tab clears the pin; coordinates are not added to the URL or flight feed.

The nearby list uses fresh airborne reports within 25 km, sorted by horizontal distance, with bearing measured clockwise from north. **Sky view from pin** fixes the Cesium camera at the pin and provides heading/elevation controls and a view height of 2–500 m above the flat map. **Look at aircraft** aims at a current nearby aircraft; it does not guarantee real-world visibility. Unknown/stale altitude and below-horizon aircraft cannot be aimed at. Geometric altitude is preferred; barometric fallback is labeled approximate. The view does not model building or terrain obstruction, and aircraft models/markers are visually scaled. Sky view uses the latest fresh observation for both direction and rendering, without the map’s 10-second display buffer or historical trails. Exit sky view to restore normal map controls. Demo observations remain explicitly simulated.

Postal search uses the free OneMap Search API, which requires an account: https://www.onemap.gov.sg/apidocs/register . Configure **ONEMAP_EMAIL** and **ONEMAP_PASSWORD** privately in the Vercel production environment (and local `.env` only if using the local server); never use `VITE_` variables or commit credentials. Registration, email verification, password entry and acceptance of terms belong to the account owner. Alternatively configure **ONEMAP_ACCESS_TOKEN** as a production secret to use an existing token without storing your password. This token must be replaced when it expires; email/password configuration takes priority and renews tokens automatically. Without either configuration, postal lookup explains its unavailability and Drop pin remains functional.

`POST /api/location/postal` forwards only the explicitly submitted postal code to OneMap. OneMap token acquisition is server-side, cached privately in Redis, and protected with a short lock/backoff. Lookup responses are not stored in the shared aircraft snapshot or a location-history database. Search is limited to five requests per viewer per Redis minute and 20 globally. Missing Redis/configuration, provider denial, expired authentication (including OneMap HTTP 200 error envelopes), or quota errors fail safely. Search does not require or request GPS permission.

## Aircraft follow and regions

Select a fresh airborne aircraft with altitude, then **Follow aircraft** for a trailing 3D view. No observer pin or device location is needed. The bottom card shows buffered altitude, ground speed and heading (or course); View controls adjusts distance, orbit and elevation, resets behind the aircraft, switches map style and selects another aircraft. Exit or Escape restores the map camera. Stale data pauses the view; lost targets exit. Aircraft models are simplified, heights approximate and terrain flat. Historical routes are labeled as such; missing routes remain unknown.

Satellite uses EOX's **2024** Sentinel-2 cloudless layer, containing modified Copernicus Sentinel data, under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) for this personal, non-commercial tracker. Attribution links to [EOX Maps](https://maps.eox.at/); failed tiles switch to the day map. The backdrop is historical imagery, not a current airport photograph.

The cloud edition offers Singapore (500 km), Tokyo (200 km) and Malaysia (200 km around the selected airport). Choose Malaysia and search the airport catalogue by name, ICAO or IATA code. A map marker identifies the selected airport even when receivers report no aircraft. The displayed radius describes the extent of the aircraft query. Official airspace boundaries are a separate data product.

Singapore stores its own movement ledger. Tokyo and each Malaysian airport have separate traffic caches. The server polls only the regions people are viewing. Malaysian airports share a FlyItalyADSB allowance of 16 upstream polls per rolling minute and 2,880 per UTC day. At two polls per minute each for Singapore and Tokyo, the combined regional maximum over 31 days is 267,840 calls. Archive lookups share their existing separate 100-per-day allowance. The server accepts only catalogue IDs. [FlyItalyADSB limits](https://flyitalyadsb.com/data/api/docs/limits-and-errors/) · [Data attribution](https://flyitalyadsb.com/data/products/using-the-data/)

On the map, the tracker selects the A320, A350, and 777 meshes by reported ICAO type. Other types use the generic aircraft. See the [aircraft model credits, modifications, and rebuild commands](../data/models/ATTRIBUTION.md). The selected airliner in Follow uses the Airbus5717 A320 as a representative visual. The flight card retains the reported type. Unidentified types and non-airliners keep the usual fallback. The older `build_specific_models.py` generates procedural prototypes and would overwrite the widebody assets.

The daytime follow view uses the CC0 Poly Haven sky documented by [3DStreet](https://github.com/Perryong/3dstreet), warm camera-side lighting, a narrower camera field of view and a purple observed trail. Cesium remains the renderer; no 3DStreet application code or second renderer is bundled. The sky is decorative, not live weather. Existing approximate airport geometry is hidden while following so it does not obscure the satellite image. Terrain remains flat.

## Regional weather overlays

Use **Traffic** and **Weather** to switch views in the same sidebar. On smaller screens, the same controls appear in the map drawer. Use **Collapse panels** to see more of the map. In Traffic, search by callsign, registration or a supported passenger flight number. For example, `SQ442` and `sq 442` find the broadcast callsign `SIA442`. Select a flight to locate it, then open Weather to adjust a layer or replay rain radar.

**Share this aircraft** sends a short-lived link from an eligible live aircraft card. The recipient opens the same region and selects the aircraft if its reported address and callsign still match a recent observation. Links expire 15 minutes after the shared observation. If the aircraft leaves coverage, choose **View current traffic**. The link contains the aircraft identity, region and observation time.

Wind and Rain radar are off initially and remember their state for the browser session. Both layers are available in Singapore Live mode, including Cesium aircraft-follow and pinned views. The Singapore aircraft map spans a 500 km radius; regional model wind samples cover that area, while the widest official NEA rain-radar product covers 480 km. Coverage outside the radar product remains unknown.

**Regional surface wind · 10 m** shows Open-Meteo model estimates across the 500 km Singapore region. Color indicates speed in m/s. Short trails move downwind and switch to stationary arrows with reduced motion. The model valid time is shown in SGT. The layer uses a 125 km grid of 49 requested locations and fills the space between four neighboring samples with the same valid time. Gaps stay transparent. An isolated reading appears as an arrow or calm ring at its reported coordinates. At the edge of coverage, this symbol can extend beyond the shaded field.

**Changi outlook** opens independently of Wind or Rain radar. It stays at Changi Airport when you pan the map, select a flight or move your observer pin. It shows modelled relative humidity at 2 m, mean sea-level pressure in hPa, and conditions with daily low and high temperatures for the next five Singapore calendar days starting tomorrow. Each missing value is labelled unavailable. Current readings are marked stale after 30 minutes and expire after one hour. Forecasts are marked stale one hour after retrieval and expire after six hours.

In Malaysia, **Wind** shows model estimates within 200 km of the selected airport. Choose **Nationwide wind** to see Peninsular and East Malaysia together. Each circle has its own model update time. Choose **Airport wind** to return to the selected airport. The airport outlook shows relative humidity, mean sea-level pressure and the next five local forecast dates.

**Malaysia rain radar** displays RainViewer’s latest composite around the selected airport. The coverage mask marks Long Akah (LKH) and Long Lellang (LGL) as **Outside radar coverage**. A covered airport can have a valid radar frame with no rain echoes. The MYT timestamp identifies when RainViewer generated the composite. After 20 minutes, the latest usable frame carries an **Updates delayed** label. Individual station scan times can vary. The browser loads RainViewer imagery directly. Its personal-use terms require visible attribution. [Weather Maps API and coverage mask](https://www.rainviewer.com/api/weather-maps-api.html) · [RainViewer API terms](https://www.rainviewer.com/api.html)

Singapore rain radar uses MSS/NEA's 480 km product through data.gov.sg. The sidebar shows a loading message until the first image appears. During a refresh, the timestamp identifies the image still on the map. A transparent area on a loaded image means there is no visible radar echo there. If the image fails to load, the sidebar reports it as unavailable. The opacity slider adjusts the displayed image. Its supplied geographic bounds are used for approximate placement of the local azimuthal-equidistant image; this is not precision navigation imagery. Missing, stale or expired data are hidden rather than presented as calm or dry conditions.

**Changi rain gauge** shows the five-minute rainfall total at Changi Meteorological Station (S24) beside the live Singapore radar. Its SGT timestamp comes from the station reading. A measured zero appears as **0 mm in 5 min**. Readings older than ten minutes are marked **Delayed** and readings older than thirty minutes are unavailable. The gauge is hidden during past-hour replay. The radar image carries its own time. [NEA rainfall dataset](https://data.gov.sg/datasets/d_6580738cdd7db79374ed3152159fbd69/view) · [Singapore Open Data Licence](https://data.gov.sg/open-data-licence)

`GET /api/weather?layer=wind_regional|radar_wide|radar_history|changi_rainfall|changi_outlook` serves these new responses. Legacy `wind` and `radar` layers remain available for already-open older clients, with separate caches so 70 km images cannot appear as 480 km. Regional responses identify model/source/height/coverage explicitly; the common `observed_at` envelope field carries model valid time for `wind_regional`.

Open-Meteo's free API requires no key for this personal, non-commercial tracker. Model data is under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), with [Open-Meteo attribution](https://open-meteo.com/). NEA data uses the [Singapore Open Data Licence](https://data.gov.sg/open-data-licence). Optional `DATAGOV_API_KEY` belongs only in private backend configuration and is never sent to Open-Meteo. Upstream hosts, queries and regional coordinates are fixed by the server, not supplied by viewers.

**Past hour** opens paused. Use **Play radar**, the time slider, or **Return to Live**. Malaysia uses available RainViewer frames at 10-minute intervals and displays MYT. Singapore displays SGT. Aircraft and wind continue updating independently. Playback advances every two seconds after the requested image loads; the on-map timestamp describes the displayed image. Missing observations are omitted and the available count is shown. Tabs pause playback when hidden. Turning radar off, switching airports or leaving Live mode exits replay.

Singapore radar history is fetched only while replay is open, adding one shared request every 300 seconds. The backend requests at most two fixed NEA calendar-day pages (two only across Singapore midnight), selects up to 13 actual observations within the last hour, and caches them under the same weather limits. Moving the slider makes no metadata API requests. The browser retains at most 13 decoded images, hides expired links and snapshots older than 15 minutes, and never treats missing frames as dry weather. Usage of wind, outlook, live radar and history counts toward the shared weather allowance.

Visible tabs poll regional wind every 15 minutes while enabled, the outlook every 15 minutes while open, and Singapore radar every five minutes while enabled. Redis shares the upstream refresh across viewers. At continuous use, Singapore wind requests up to 4,704 model locations per day and its outlook adds up to 96 single-location requests. A Malaysian airport wind refresh costs 13 model locations. Nationwide wind requests 21 locations per circle, and an airport outlook uses one. Their shared allowance holds 400 units and replenishes one every 20 seconds, limiting Malaysia to 4,720 locations in any 24 hours. The outlook request retrieves six local dates so the card can show the five full days after today.

The Pages frontend calls the separately deployed weather API. Deploy the Vercel backend with the airport and wind-area data before publishing the Malaysia frontend. Singapore uses the default API scope. For Malaysia, both `/api/aircraft` and `/api/weather` accept an airport region such as `region=my-wmkk`. The `wind_regional` layer also accepts `my-peninsular` and `my-east`.

The weather API allows four origin requests per viewer per minute and 20 total per minute. A viewer who requests both live Singapore radar (`radar_wide`) and the Changi rain gauge (`changi_rainfall`) in the same minute can make a fifth request for a current Singapore layer. That request counts toward the total and monthly allowances.

The Vercel weather layers share the existing 100,000 estimated Redis command-unit allowance per UTC month, reserving 32 units per origin request, at most 3,125 requests. With regional wind and live radar alone, the allowance covers about 195 viewing hours without CDN sharing. Legacy clients also consume this allowance. Exhaustion returns HTTP 429 with a retry time at the next UTC month. This is a conservative weather allowance, not an account-wide bill cap: aircraft/location requests and rejected probes still consume Redis commands. Automatic paid upgrades remain disabled.

A weather provider 401/403 persists a denial flag for the requested layer. After correcting credentials or obtaining access, an operator may clear the affected key. Singapore uses `changi:weather:v1:{layer}:denied` and Malaysia uses `changi:weather:v1:{region}:{layer}:denied`. Do not clear denial state to retry blocked access. Redis failures stop provider requests rather than skipping coordination.

Weather browser checks: build Pages with the configured backend, then run `WEATHER_PAGES_TEST=1 npm run test:pages -- --workers=1` from `frontend/`. These use explicit fixtures; production verification separately checks live regional observations and estimates.

### Verify the Malaysia view

Run `python3 scripts/verify_malaysia_airports.py` to check the catalogue against the reconciled aviation inventory. [Inventory, source editions and known exceptions](../data/malaysia/SOURCES.md)

For the browser regression, build the Pages client with the HTTP transport and run the Malaysia scenarios from the repository root. The tests supply their own aircraft and weather responses.

```sh
VITE_STATIC_HOST=true VITE_LIVE_TRANSPORT=http VITE_API_BASE_URL=https://sg-changi-feed-test.vercel.app npm --prefix frontend run build:pages
MALAYSIA_PAGES_TEST=1 npm --prefix frontend run test:pages -- --workers=1
```

On 29 November 2026, a locally served Pages build connected to the updated backend showed AXM347 in the Kuala Lumpur region and a five-day outlook at Bario. The screenshots use live provider responses. [Kuala Lumpur traffic](evidence/malaysia-real-klia-traffic.webp) · [Bario outlook](evidence/malaysia-real-bario-weather.webp)

Radar screenshots from the Pages build show a real RainViewer frame over Senai and the coverage message at Long Lellang. [Senai radar](evidence/malaysia-radar-senai.webp) · [Long Lellang on phone](evidence/malaysia-radar-long-lellang.webp)

The local Pages preview shows both nationwide wind circles using Open-Meteo data valid at 19:00 MYT on 29 November 2026. [Desktop](evidence/malaysia-nationwide-wind.webp) · [Phone](evidence/malaysia-nationwide-wind-phone.webp)

Aircraft observations are from FlyItalyADSB, weather estimates are from Open-Meteo, and the basemap is © OpenStreetMap contributors. [FlyItalyADSB, CC BY-SA 4.0](https://flyitalyadsb.com/data/products/using-the-data/) · [Open-Meteo attribution](https://open-meteo.com/en/terms) · [OpenStreetMap attribution](https://www.openstreetmap.org/copyright)
