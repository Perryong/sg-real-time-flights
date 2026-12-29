import { describe, expect, it } from "vitest";
import { cabinProfiles } from "./catalog";
import { buildCabinLayout } from "./layout";
import type { CabinClass } from "./profile";

function layout(id: string) {
  const profile = cabinProfiles.find(candidate => candidate.id === id)!;
  return buildCabinLayout(profile);
}

describe("published cabin configurations", () => {
  it("covers five aircraft types and all eight configurations", () => {
    expect(new Set(cabinProfiles.map(profile => profile.aircraftType))).toEqual(new Set(["A320", "A359", "A35K", "B77L", "B77W"]));
    expect(new Set(cabinProfiles.map(profile => profile.id)).size).toBe(8);
  });

  it.each(cabinProfiles)("matches the published classes and fits the airframe for $id", profile => {
    const cabin = buildCabinLayout(profile);
    const seats = cabin.rows.flatMap(row => row.seats);
    const counts: Partial<Record<CabinClass, number>> = {};
    for (const seat of seats) counts[seat.cabinClass] = (counts[seat.cabinClass] ?? 0) + 1;

    expect(counts).toEqual(profile.expectedSeats);
    expect(new Set(seats.map(seat => seat.id)).size).toBe(seats.length);
    expect(new Set(cabin.rows.map(row => row.number)).size).toBe(cabin.rows.length);
    expect(cabin.bounds.frontY - cabin.bounds.rearY).toBeCloseTo(profile.airframe.cabinLengthM);
    expect(cabin.wing.halfSpan * 2).toBe(profile.airframe.spanM);
    expect(cabin.wing.leadingY).toBeGreaterThan(cabin.wing.trailingY);
    expect(profile.sources.length).toBeGreaterThanOrEqual(2);
    for (const seat of seats) {
      expect(seat.eye[1]).toBeGreaterThan(cabin.bounds.rearY);
      expect(seat.eye[1]).toBeLessThan(cabin.bounds.frontY);
      expect(Math.abs(seat.eye[0]) + seat.widthM / 2).toBeLessThanOrEqual(cabin.bounds.halfWidth);
    }
  });

  it("uses Scoot's seat measurements and keeps the passenger rows in a single-aisle layout", () => {
    const cabin = layout("scoot-a320-180");
    const exit = cabin.rows.find(row => row.number === 12)!;
    const back = cabin.rows.find(row => row.number === 13)!;
    expect(exit.aisles).toHaveLength(1);
    expect(exit.seats[0]).toMatchObject({ id: "12A", widthIn: 17.8, pitchIn: 39 });
    expect(exit.seats[0].widthM).toBeCloseTo(17.8 * 0.0254);
    expect(exit.y - back.y).toBeCloseTo(38 * 0.0254);
  });

  it("keeps skipped rows, omitted positions, and the twin aisles in the Long Haul A350", () => {
    const cabin = layout("sia-a359-long-haul");
    expect(cabin.rows.some(row => row.number === 13)).toBe(false);
    const row = cabin.rows.find(candidate => candidate.number === 46)!;
    expect(row.seats.map(seat => seat.column).join("")).toBe("ABCHJK");
    expect(row.aisles).toHaveLength(2);
  });

  it("keeps the Cathay windowless seats and preserves the other seats in the row", () => {
    const row = layout("cathay-a35k-334").rows.find(candidate => candidate.number === 59)!;
    expect(row.seats.map(seat => seat.id)).toEqual(["59A", "59C", "59D", "59E", "59G", "59H", "59K"]);
    expect(row.seats.filter(seat => seat.windowless).map(seat => seat.id)).toEqual(["59A", "59K"]);
    expect(row.seats.find(seat => seat.id === "59A")?.window).toBeNull();
  });

  it("preserves Qatar's Economy ranges and the distinct Business cabins", () => {
    const qsuite = layout("qatar-b77l-272");
    const standard = layout("qatar-b77l-276");
    expect(qsuite.rows[0].seats.some(seat => seat.rearFacing)).toBe(true);
    expect(standard.rows[0].seats).toHaveLength(6);
    expect(standard.rows[0].seats[0].pitchIn).toBeUndefined();
    const economy = qsuite.rows.find(row => row.cabinClass === "Economy")!;
    expect(economy.seats[0]).toMatchObject({ pitchIn: [31, 32], widthIn: [16.9, 17.4] });
  });
});
