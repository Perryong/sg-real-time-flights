import { compactFlightIdentifier, flightIdentity } from "./flightIdentity";
import { changiIntent } from "./routes";
import type { Observation, Track } from "./types";

export type ChangiTrafficView = "nearby" | "inbound" | "outbound";
export type TrafficFilter = "all" | "airborne";

function matchesAircraft(o: Observation, query: string) {
  if (`${o.callsign ?? ""} ${o.provider_id} ${o.registration ?? ""}`.toLowerCase().includes(query.toLowerCase())) {
    return true;
  }
  const flightNumber = compactFlightIdentifier(query);
  return flightNumber !== "" && (
    compactFlightIdentifier(o.callsign ?? "") === flightNumber ||
    (o.mode === "live" && flightIdentity(o)?.passengerNumber === flightNumber)
  );
}

export function filterTraffic(tracks: Track[], { view, filter, query, now }: {
  view: ChangiTrafficView;
  filter: TrafficFilter;
  query: string;
  now: number;
}) {
  if (view === "nearby" && filter === "all" && !query) return tracks;

  return tracks.filter(({ latest }) =>
    (filter === "all" || latest.ground === false) &&
    (!query || matchesAircraft(latest, query)) &&
    (view === "nearby" || changiIntent(latest, now) === view),
  );
}
