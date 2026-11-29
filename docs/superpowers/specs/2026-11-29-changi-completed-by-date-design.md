# Browse completed Changi flights by UTC date

In Completed flights, choose a UTC date to see flights observed at Singapore Changi (SIN/WSSS). The date is the only required input. Default to yesterday UTC and offer the previous seven UTC dates, including when the browser is in another time zone.

## Approaches

The user chose a fixed Changi archive. Using the current map region would make the same search return different airports as the user navigates. An airport picker would allow broader searches and add a second input.

## Search and replay

Fetch FlyItalyADSB’s arrival and departure lists for Changi on the server. Label the selected date using the provider’s flight-start UTC day convention, including for legs that cross midnight. Show the observed route, callsign when available, direction and UTC event time. Sort by observed Changi event time, latest first. Identify each leg by aircraft address and observed start time so selecting a repeated callsign opens the correct leg.

Fetch the selected leg’s track on demand using the existing replay and altitude display. Returning to the list restores the chosen date and results. Keep FlyItalyADSB attribution visible and reuse the existing cache and request limits. If one direction is unavailable, show the available direction with a notice. Distinguish zero observations from unavailable archive coverage.

## Acceptance

- A date alone returns the airport’s observed legs. Searching the list fetches no aircraft traces.
- Picking either of two legs with the same callsign opens its own route and altitude history. A cross-midnight replay can include both UTC dates.
- UTC date bounds work around local midnight. Empty results, missing fields and partial provider failures have explicit states.
- Playwright covers the date search, choosing a leg and returning to the results.

[FlyItalyADSB flight history API](https://flyitalyadsb.com/data/api/docs/endpoints/#observed-flights)
