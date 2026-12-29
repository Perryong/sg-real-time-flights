import type { CabinAirframe, CabinClass, CabinProfile, CabinRowSpec, SeatDimension } from "./profile";

// Aircraft-local metres. X points right, Y forward, Z up.
export type CabinPoint = readonly [x: number, y: number, z: number];

type Side = "left" | "right";
type CabinWindow = {
  readonly side: Side;
  readonly center: CabinPoint;
};
type WingPosition = "Ahead of the wing" | "Over the wing" | "Behind the wing";

export type CabinSeat = {
  readonly id: string;
  readonly row: number;
  readonly column: string;
  readonly cabinClass: CabinClass;
  readonly eye: CabinPoint;
  readonly window: CabinWindow | null;
  readonly windowless: boolean;
  readonly rearFacing: boolean;
  readonly positionLabel: "Left window" | "Right window" | "Windowless" | "Middle" | "Aisle";
  readonly wingLabel: WingPosition;
  readonly widthIn?: SeatDimension;
  readonly pitchIn?: SeatDimension;
  readonly widthM: number;
  readonly slotWidthM: number;
};

type CabinAisle = {
  readonly x: number;
  readonly width: number;
};

export type CabinRow = {
  readonly number: number;
  readonly cabinClass: CabinClass;
  readonly y: number;
  readonly pitchM: number;
  readonly gapBeforeM: number;
  readonly featuresBefore: readonly string[];
  readonly aisles: readonly CabinAisle[];
  readonly windows: readonly CabinWindow[];
  readonly seats: readonly CabinSeat[];
};

export type CabinLayout = {
  readonly airframe: CabinAirframe;
  readonly aircraftType?: CabinProfile["aircraftType"];
  readonly bounds: { readonly frontY: number; readonly rearY: number; readonly halfWidth: number };
  readonly wing: {
    readonly leadingY: number;
    readonly trailingY: number;
    readonly halfSpan: number;
    readonly sweepDeg: number;
  };
  readonly rows: readonly CabinRow[];
  readonly windowWidth: number;
  readonly windowHeight: number;
};

const classDimensions: Record<CabinClass, { pitchM: number; widthM: number }> = {
  First: { pitchM: 1.83, widthM: 0.71 },
  Business: { pitchM: 1.10, widthM: 0.54 },
  "Premium Economy": { pitchM: 0.97, widthM: 0.48 },
  Economy: { pitchM: 0.80, widthM: 0.45 },
};

function metres(dimension: SeatDimension | undefined, fallback: number) {
  if (dimension === undefined) return fallback;
  const inches = typeof dimension === "number" ? dimension : (dimension[0] + dimension[1]) / 2;
  return inches * 0.0254;
}

function buildLayout(
  airframe: CabinAirframe,
  specs: readonly CabinRowSpec[],
  aircraftType?: CabinProfile["aircraftType"],
): CabinLayout {
  const halfWidth = airframe.cabinWidthM / 2;
  const frontY = airframe.cabinStartFromNoseM === undefined
    ? airframe.cabinLengthM / 2
    : airframe.lengthM / 2 - airframe.cabinStartFromNoseM;
  const rearY = frontY - airframe.cabinLengthM;
  const wing = {
    leadingY: airframe.lengthM / 2 - airframe.wing.leadingFromNoseM,
    trailingY: airframe.lengthM / 2 - airframe.wing.trailingFromNoseM,
    halfSpan: airframe.spanM / 2,
    sweepDeg: airframe.wing.sweepDeg,
  };

  const sectionSlots = new Map<string, number[]>();
  const sectionKey = (row: CabinRowSpec) => `${row.cabinClass}:${row.groups.length}`;
  for (const row of specs) {
    const key = sectionKey(row);
    const previous = sectionSlots.get(key);
    sectionSlots.set(key, row.groups.map((group, index) => Math.max(group.length, previous?.[index] ?? 0)));
  }

  const rowPitches = specs.map((row) =>
    row.longitudinalSpacingM ?? metres(row.pitchIn, classDimensions[row.cabinClass].pitchM),
  );
  const offsets = rowPitches.map((pitch, index) => {
    if (index === 0) return pitch / 2;
    return specs[index].cabinClass === specs[index - 1].cabinClass ? pitch : (pitch + rowPitches[index - 1]) / 2;
  });
  const fixedOffset = (index: number) => specs[index].longitudinalSpacingM !== undefined ||
    (specs[index].pitchIn !== undefined && (index === 0 || specs[index].cabinClass === specs[index - 1].cabinClass));
  const gapSizes = specs.map((row, index) => {
    const facilities = (row.featuresBefore ?? []).filter((feature) =>
      !(feature === "Overwing exits" && row.pitchIn !== undefined),
    );
    if (facilities.length > 0) return (halfWidth < 2 ? 0.45 : 0.85) + facilities.length * 0.36;
    return index > 0 && specs[index - 1].cabinClass !== row.cabinClass ? 0.32 : 0;
  });
  const aftClearance = rowPitches.at(-1)! / 2;
  const fixedLength = offsets.reduce((total, offset, index) => total + (fixedOffset(index) ? offset : 0), aftClearance);
  const estimatedLength = offsets.reduce((total, offset, index) => total + gapSizes[index] + (fixedOffset(index) ? 0 : offset), 0);
  const estimateScale = estimatedLength > 0
    ? Math.min(halfWidth < 2 ? 1 : 1.20, Math.max(0, (airframe.cabinLengthM - fixedLength) / estimatedLength))
    : 1;
  const gaps = gapSizes.map((gap) => gap * estimateScale);
  const distances = offsets.map((offset, index) => (fixedOffset(index) ? offset : offset * estimateScale) + gaps[index]);
  const footprint = distances.reduce((total, distance) => total + distance, aftClearance);
  const fit = footprint > airframe.cabinLengthM ? airframe.cabinLengthM / footprint : 1;
  let y = (frontY + rearY) / 2 + Math.min(airframe.cabinLengthM, footprint) / 2;

  const rows = specs.map((row, index): CabinRow => {
    const pitchM = rowPitches[index] * (fixedOffset(index) || row.pitchIn !== undefined ? 1 : estimateScale) * fit;
    const gapBeforeM = gaps[index] * fit;
    y -= distances[index] * fit;
    const rowY = y;

    const wingLabel: WingPosition = rowY > wing.leadingY
      ? "Ahead of the wing"
      : rowY < wing.trailingY ? "Behind the wing" : "Over the wing";
    const slots = sectionSlots.get(sectionKey(row))!;
    const aisleWidth = halfWidth < 2 ? 0.50 : 0.55;
    const wallClearance = halfWidth < 2 ? 0.12 : 0.16;
    const slotsTotal = slots.reduce((total, count) => total + count, 0);
    const slotWidthM = (airframe.cabinWidthM - 2 * wallClearance - aisleWidth * (slots.length - 1)) / slotsTotal;
    let x = -halfWidth + wallClearance;
    const aisles: CabinAisle[] = [];
    const windows: CabinWindow[] = (["left", "right"] as const).flatMap((side) => {
      const group = side === "left" ? row.groups[0] : row.groups.at(-1)!;
      const outer = side === "left" ? group.trimStart()[0] : group.trimEnd().at(-1);
      if (outer && row.windowless?.includes(outer)) return [];
      return [{ side, center: [side === "left" ? -halfWidth : halfWidth, rowY + 0.025, 1.30] }];
    });

    const seats = row.groups.flatMap((group, groupIndex) => {
      const firstGroup = groupIndex === 0;
      const lastGroup = groupIndex === row.groups.length - 1;
      const spareSlots = slots[groupIndex] - group.length;
      const offset = firstGroup ? 0 : lastGroup ? spareSlots : spareSlots / 2;
      const groupSeats = Array.from(group).flatMap((column, slot): CabinSeat[] => {
        if (column === " ") return [];
        const seatX = x + (slot + offset + 0.5) * slotWidthM;
        const windowless = row.windowless?.includes(column) ?? false;
        const firstSlot = slot + offset === 0;
        const lastSlot = slot + offset === slots[groupIndex] - 1;
        const leftWindow = firstGroup && firstSlot;
        const rightWindow = lastGroup && lastSlot;
        const byAisle = (!firstGroup && firstSlot) || (!lastGroup && lastSlot);
        const side = seatX < 0 ? "left" : "right";
        const window = windows.find((option) => option.side === side);

        return [{
          id: `${row.number}${column}`,
          row: row.number,
          column,
          cabinClass: row.cabinClass,
          eye: [seatX, rowY, 1.32],
          window: windowless ? null : window ?? null,
          windowless,
          rearFacing: row.rearFacing?.includes(column) ?? false,
          positionLabel: windowless ? "Windowless"
            : leftWindow ? "Left window"
              : rightWindow ? "Right window"
                : byAisle ? "Aisle" : "Middle",
          wingLabel,
          widthIn: row.widthIn,
          pitchIn: row.pitchIn,
          widthM: metres(row.widthIn, classDimensions[row.cabinClass].widthM),
          slotWidthM,
        }];
      });
      x += slots[groupIndex] * slotWidthM;
      if (!lastGroup) {
        aisles.push({ x: x + aisleWidth / 2, width: aisleWidth });
        x += aisleWidth;
      }
      return groupSeats;
    });

    return { number: row.number, cabinClass: row.cabinClass, y: rowY, pitchM, gapBeforeM,
      featuresBefore: row.featuresBefore ?? [], aisles, windows, seats };
  });

  const windows = rows.flatMap((row) => row.windows);
  const rowsWithNearbyWindows = rows.map((row) => ({
    ...row,
    seats: row.seats.map((seat) => {
      if (seat.window || seat.windowless) return seat;
      const side = seat.eye[0] < 0 ? "left" : "right";
      let nearest: CabinWindow | null = null;
      for (const window of windows) {
        if (window.side === side && (!nearest || Math.abs(window.center[1] - row.y) < Math.abs(nearest.center[1] - row.y))) {
          nearest = window;
        }
      }
      return { ...seat, window: nearest };
    }),
  }));

  return { airframe, aircraftType, bounds: { frontY, rearY, halfWidth }, wing, rows: rowsWithNearbyWindows,
    windowWidth: 0.42, windowHeight: 0.59 };
}

export function buildCabinLayout(profile: CabinProfile): CabinLayout {
  return buildLayout(profile.airframe, profile.rows, profile.aircraftType);
}

export const demoCabinLayout = buildLayout({
  lengthM: 37.1,
  cabinLengthM: 24,
  cabinWidthM: 3.74,
  spanM: 34.2,
  wing: { leadingFromNoseM: 13.55, trailingFromNoseM: 18.70, sweepDeg: 25.7 },
}, Array.from({ length: 30 }, (_, index) => ({
  number: index + 1,
  cabinClass: "Economy",
  groups: ["ABC", "DEF"],
})));
