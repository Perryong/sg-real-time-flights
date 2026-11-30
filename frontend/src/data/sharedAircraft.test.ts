import { describe, expect, it } from "vitest";
import {
  aircraftShareTime,
  aircraftShareUrl,
  createSharedAircraft,
  findSharedAircraft,
  readSharedAircraft,
} from "./sharedAircraft";
import { track } from "./testHelpers";
import type { Observation, Track } from "./types";

const now = 1_790_000_000;
const shared = {
  region: "my-wmkk",
  address: "abc123",
  callsign: "SIA320",
  observedAt: (now - 5) * 1000,
} as const;
const hash = `#aircraft=abc123&region=my-wmkk&callsign=SIA320&at=${shared.observedAt}`;
const liveTrack = (report: Partial<Observation> = {}): Track => {
  const entry = track([now - 5]);
  const latest = {
    ...entry.latest,
    id: "live:icao24:abc123",
    mode: "live",
    provider: "adsb.fi",
    provider_id: "ABC123",
    callsign: " sia320  ",
    ...report,
  } satisfies Observation;
  return { ...entry, id: latest.id, latest, history: [latest] };
};

describe("aircraft share links", () => {
  it("round-trips only the observation identity at the hosted app path", () => {
    const outgoing = createSharedAircraft("my-wmkk", liveTrack(), now);
    expect(outgoing).toEqual(shared);
    const url = aircraftShareUrl(outgoing!, {
      origin: "https://example.test",
      pathname: "/changi/",
      ...{ search: "?pin=private", hash: "#camera" },
    });
    expect(url).toBe(`https://example.test/changi/${hash}`);
    expect(readSharedAircraft(new URL(url).hash)).toEqual({
      phase: "pending",
      aircraft: shared,
      firstLagAt: null,
    });
  });

  it.each(["singapore", "tokyo", "my-wmkk"])("accepts %s", region => {
    expect(readSharedAircraft(hash.replace("my-wmkk", region)).phase).toBe("pending");
  });

  it.each([
    hash.replace("abc123", "abc12_"),
    hash.replace("my-wmkk", "my-peninsular"),
    hash.replace("my-wmkk", "seoul"),
    hash.replace("&callsign=SIA320", ""),
    hash.replace("SIA320", "%00"),
    hash.replace(String(shared.observedAt), "1.25e3"),
    hash + "&region=tokyo",
    hash + "&pin=01",
  ])("rejects a malformed aircraft link", malformed => {
    expect(readSharedAircraft(malformed)).toEqual({ phase: "invalid" });
  });

  it("validates the observation time against the live clock after parsing", () => {
    const result = readSharedAircraft(hash);
    if (result.phase !== "pending") throw new Error("Expected a valid aircraft link");
    expect(aircraftShareTime(result.aircraft, shared.observedAt - 1)).toBe("invalid");
    expect(aircraftShareTime(result.aircraft, shared.observedAt + 899_999)).toBe("current");
    expect(aircraftShareTime(result.aircraft, shared.observedAt + 900_000)).toBe("expired");
    expect(readSharedAircraft("").phase).toBe("idle");
  });

  it.each([
    { mode: "recorded" },
    { mode: "simulated" },
    { callsign: null },
    { position_time: null },
    { position_time: now - 61 },
    { timestamp_quality: "unknown" },
    { id: "live:adsb.fi:~abc123", provider_id: "~abc123" },
  ] satisfies Partial<Observation>[])("cannot share an observation with %j", report => {
    expect(createSharedAircraft("singapore", liveTrack(report), now)).toBeNull();
  });

  it("uses an exact current observation and accepts the canonical aircraft address", () => {
    const current = liveTrack({ provider_id: "", position_time: now - 1 });
    expect(findSharedAircraft(
      shared,
      [liveTrack({callsign: "SIA320A"}), liveTrack({id: "live:icao24:abc124", provider_id: "abc124"}), current],
      now,
    )).toEqual({ phase: "found", track: current });
  });

  it("never restores a match from an older, unverified, or historical observation", () => {
    const earlier = liveTrack({position_time: now - 6});
    const unknown = liveTrack({position_time: null});
    const currentWithDifferentCallsign = liveTrack({callsign: "SIA32"});
    currentWithDifferentCallsign.history.unshift(liveTrack().latest);
    const simulated = liveTrack({mode: "simulated"});
    expect(findSharedAircraft(shared, [earlier, unknown, currentWithDifferentCallsign, simulated], now)).toEqual({ phase: "behind" });
    expect(findSharedAircraft(shared, [liveTrack()], now + 61)).toEqual({ phase: "missing" });
  });

  it("does not restore an ambiguous match", () => {
    const first = liveTrack();
    const otherSource = liveTrack({ id: "live:adsb.fi:abc123" });
    expect(findSharedAircraft(shared, [first, otherSource], now)).toEqual({ phase: "missing" });
  });
});
