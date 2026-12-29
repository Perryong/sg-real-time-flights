#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
python_bin=${PYTHON:-python3}
for tool in redis-server redis-cli; do
  command -v "$tool" >/dev/null || { echo "Install $tool to run the shared-cache tests." >&2; exit 1; }
done
export LIVE_ENABLED=false ADSBFI_PERSONAL_USE=false FLYITALYADSB_ENABLED=false OPENSKY_ENABLED=false AEROAPI_ENABLED=false
"$python_bin" -m pytest -q
PYTHONPATH=. "$python_bin" scripts/build_fixtures.py --check
"$python_bin" scripts/verify_airport.py
"$python_bin" scripts/verify_malaysia_airports.py
npm --prefix frontend test
export VITE_STATIC_HOST=true VITE_API_BASE_URL='' VITE_LIVE_TRANSPORT=''
unset HOSTED_WEATHER_PAGES_TEST MALAYSIA_PAGES_TEST CLOUD_PAGES_TEST JOURNEY_PAGES_TEST WEATHER_PAGES_TEST FOLLOW_PAGES_TEST OBSERVER_PAGES_TEST LIVE_CABIN_PAGES_TEST
npm --prefix frontend run build:pages
npm --prefix frontend run test:pages -- --workers=1
