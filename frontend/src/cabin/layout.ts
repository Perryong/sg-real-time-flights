// Aircraft-local metres. X points right, Y forward, Z up.
export type CabinPoint = readonly [x: number, y: number, z: number];

type CabinWindow = {
  readonly side: "left" | "right";
  readonly center: CabinPoint;
};

const columns = [
  { letter: "A", x: -1.50, place: "Window", side: "left" },
  { letter: "B", x: -1.00, place: "Middle", side: "left" },
  { letter: "C", x: -0.50, place: "Aisle", side: "left" },
  { letter: "D", x: 0.50, place: "Aisle", side: "right" },
  { letter: "E", x: 1.00, place: "Middle", side: "right" },
  { letter: "F", x: 1.50, place: "Window", side: "right" },
] as const;

type CabinColumn = typeof columns[number];
type WingPosition = "Ahead of the wing" | "Over the wing" | "Behind the wing";

export type CabinSeat = {
  readonly id: string;
  readonly row: number;
  readonly column: CabinColumn["letter"];
  readonly eye: CabinPoint;
  readonly window: CabinWindow;
  readonly positionLabel: "Left window" | "Right window" | "Middle" | "Aisle";
  readonly wingLabel: WingPosition;
};

export const cabin = {
  rowPitch: 0.80,
  sideWall: 1.87,
  eyeHeight: 1.32,
  windowHeight: 0.59,
  windowWidth: 0.42,
  wing: { firstRow: 10, lastRow: 15 },
  columns: columns.map(({ letter }) => letter),
};

const rowCount = 30;
const rowY = (row: number) => (12 - row) * cabin.rowPitch;

export const cabinRows = Array.from({ length: rowCount }, (_, index) => {
  const number = index + 1;
  const y = rowY(number);
  const windows: [CabinWindow, CabinWindow] = [
    { side: "left", center: [-cabin.sideWall, y + 0.025, 1.30] },
    { side: "right", center: [cabin.sideWall, y + 0.025, 1.30] },
  ];
  const wingLabel: WingPosition = number < cabin.wing.firstRow
    ? "Ahead of the wing"
    : number <= cabin.wing.lastRow
      ? "Over the wing"
      : "Behind the wing";
  const seats = columns.map(({ letter, x, place, side }): CabinSeat => ({
    id: `${number}${letter}`,
    row: number,
    column: letter,
    eye: [x, y, cabin.eyeHeight],
    window: windows[side === "left" ? 0 : 1],
    positionLabel: place === "Window" ? side === "left" ? "Left window" : "Right window" : place,
    wingLabel,
  }));

  return { number, y, windows, seats };
});

export const defaultCabinSeat = cabinRows[11].seats[0];
