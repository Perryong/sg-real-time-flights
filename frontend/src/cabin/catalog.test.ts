import { describe, expect, it } from "vitest";
import { cabinProfiles, resolveCabin, verifiedCabinRegistrations } from "./catalog";

const now = Date.parse("2026-12-14T04:00:00Z");
const flight = { mode: "live", registration: " 9v swi ", aircraft_type: "B77W" } as const;

describe("cabin eligibility", () => {
  it("matches the published registration, including when the feed omits the aircraft type", () => {
    for (const aircraft_type of [" b77w ", null]) {
      expect(resolveCabin("live", { ...flight, aircraft_type }, now)).toMatchObject({
        kind: "verified", registration: "9V-SWI", profile: { id: "sia-b77w-264" },
      });
    }
  });

  it.each([
    ["conflicting type", { ...flight, aircraft_type: "B77L" }],
    ["missing registration", { ...flight, registration: null }],
    ["unmatched registration", { ...flight, registration: "A7-BBA", aircraft_type: "B77L" }],
    ["unexpected registration punctuation", { ...flight, registration: "9V/SWI" }],
    ["recorded source in live mode", { ...flight, mode: "recorded" as const }],
  ])("uses the unavailable state for %s", (_, observation) => {
    expect(resolveCabin("live", observation, now)).toEqual({ kind: "unavailable" });
  });

  it("keeps the example in Demo and blocks other modes", () => {
    expect(resolveCabin("simulated", flight, now)).toEqual({ kind: "example" });
    expect(resolveCabin("recorded", flight, now)).toEqual({ kind: "unavailable" });
  });

  it("uses the validity dates and rejects two current matches for the same registration", () => {
    const entry = verifiedCabinRegistrations.find(candidate => candidate.registration === "9V-SWI")!;
    expect(resolveCabin("live", flight, Date.parse(entry.validFrom) - 1, [entry]).kind).toBe("unavailable");
    expect(resolveCabin("live", flight, Date.parse(entry.reviewBy), [entry]).kind).toBe("unavailable");
    expect(resolveCabin("live", flight, now, [entry, { ...entry, registration: "9VSWI" }]).kind).toBe("unavailable");
    expect(resolveCabin("live", flight, now, [{ ...entry, profileId: "removed" }]).kind).toBe("unavailable");
  });

  it("resolves two actual A350-900 registrations to their separate configurations", () => {
    for (const [registration, id] of [["9V-SMF", "sia-a359-long-haul"], ["9V-SHI", "sia-a359-medium-haul"]]) {
      expect(resolveCabin("live", { ...flight, registration, aircraft_type: "A359" }, now)).toMatchObject({
        kind: "verified", profile: { id },
      });
    }
  });

  it("includes a unique current record with source evidence for each published registration", () => {
    const registrations = new Set<string>();
    for (const entry of verifiedCabinRegistrations) {
      const canonical = entry.registration.replaceAll("-", "");
      expect(registrations.has(canonical)).toBe(false);
      registrations.add(canonical);
      expect(entry.sources.length).toBeGreaterThanOrEqual(2);
      expect(Date.parse(entry.reviewBy)).toBeGreaterThan(Date.parse(entry.validFrom));
      expect(cabinProfiles.some(profile => profile.id === entry.profileId)).toBe(true);
    }
  });
});
