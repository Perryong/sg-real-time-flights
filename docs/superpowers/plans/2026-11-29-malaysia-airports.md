# Malaysian airport coverage implementation plan

## Goal

Replace London with searchable Malaysian airports and show the selected airport's traffic, regional wind and five-day local outlook. [Issue #34](https://github.com/Perryong/sg-real-time-flights/issues/34)

## Delivery

Build on the shared sidebar in PR #32. The Malaysia PR targets that branch for review. The work ends at a tested PR.

1. Establish a catalogue shared by TypeScript and Python. Record a stable airport ID, name, nullable ICAO and IATA codes, latitude and longitude. Reconcile the inventory against Malaysian aviation sources and document any exceptions.
2. Load that catalogue in the backend region allowlist. Reuse the bounded regional aircraft query for the selected airport. Check that one airport cannot receive another airport’s cache or consume an independent upstream quota.
3. Extend the existing regional wind and outlook adapters. Bind provider coordinates, labels and cache keys to the selected airport. Handle missing data and unsupported radar explicitly.
4. Replace London in the region selector. Support airport search, map location, selection and follow, then connect the existing sidebar to the selected airport’s weather.
5. Run backend and browser tests, including a switch between airports on different sides of Malaysia and a return to Singapore. Check the exported Vercel source, capture the built Pages client, and sample a live commercial flight independently of the synthetic regression fixtures.

The catalogue contract gates integration. Airport data, weather and the interface can progress independently after agreeing on that contract. Each worker owns distinct files. Only the active region is polled.
