import { compactFlightIdentifier } from "./flightIdentity";
import { freshness } from "./freshness";
import { isRegionId, type RegionId } from "./regions";
import type { Track } from "./types";

export interface SharedAircraft {
  region: RegionId;
  address: string;
  callsign: string;
  observedAt: number;
}

export type AircraftShareState =
  | { phase: "idle" | "invalid" | "expired" | "unavailable" | "missing" }
  | { phase: "pending"; aircraft: SharedAircraft; firstLagAt: number | null };

const lifetimeMs = 15 * 60_000;
const fields = ["aircraft", "region", "callsign", "at"];
const addressPattern = /^[0-9a-f]{6}$/i;
const parseCallsign = (value: string) => {
  const callsign = compactFlightIdentifier(value);
  return /^[A-Z0-9][A-Z0-9-]{0,7}$/.test(callsign) ? callsign : null;
};

export function aircraftShareTime(aircraft: SharedAircraft, now: number) {
  if (aircraft.observedAt > now) return "invalid";
  return now - aircraft.observedAt >= lifetimeMs ? "expired" : "current";
}

export function readSharedAircraft(hash: string): AircraftShareState {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  if (!fields.some(field => params.has(field))) return { phase: "idle" };
  const address = params.get("aircraft") ?? "";
  const region = params.get("region");
  const callsign = parseCallsign(params.get("callsign") ?? "");
  const time = params.get("at") ?? "";
  const observedAt = Number(time);
  if (
    params.size !== fields.length || !addressPattern.test(address) || !callsign || !isRegionId(region) ||
    !/^[1-9]\d*$/.test(time) || !Number.isSafeInteger(observedAt)
  ) return { phase: "invalid" };

  return {
    phase: "pending",
    aircraft: { region, address: address.toLowerCase(), callsign, observedAt },
    firstLagAt: null,
  };
}

export function aircraftShareUrl(aircraft: SharedAircraft, location: Pick<Location, "origin" | "pathname">) {
  const fields = new URLSearchParams({
    aircraft: aircraft.address,
    region: aircraft.region,
    callsign: aircraft.callsign,
    at: String(aircraft.observedAt),
  });
  return `${location.origin}${location.pathname}#${fields}`;
}

export function createSharedAircraft(region: RegionId, track: Track, now: number): SharedAircraft | null {
  const report = track.latest;
  if (report.mode !== "live" || report.timestamp_quality !== "derived" || !report.position_time) return null;

  const age = freshness(report.position_time, now);
  if (age !== "fresh" && age !== "delayed") return null;

  const canonical = /^live:icao24:([0-9a-f]{6})$/i.exec(track.id)?.[1]?.toLowerCase();
  const providerAddress = addressPattern.test(report.provider_id) ? report.provider_id.toLowerCase() : null;
  const callsign = report.callsign && parseCallsign(report.callsign);
  const address = canonical ?? providerAddress;
  if (!address || !callsign || (canonical && providerAddress && canonical !== providerAddress)) return null;

  return { region, address, callsign, observedAt: Math.floor(report.position_time * 1000) };
}

type SharedAircraftMatch =
  | { phase: "found"; track: Track }
  | { phase: "behind" | "missing" };

export function findSharedAircraft(shared: SharedAircraft, tracks: Track[], now: number): SharedAircraftMatch {
  const matches = tracks.flatMap(track => {
    const observation = createSharedAircraft(shared.region, track, now);
    return observation?.address === shared.address && observation.callsign === shared.callsign
      ? [{ track, observedAt: observation.observedAt }]
      : [];
  });
  if (matches.length !== 1) return { phase: "missing" };

  const [match] = matches;
  return match.observedAt >= shared.observedAt
    ? { phase: "found", track: match.track }
    : { phase: "behind" };
}
