import type { CabinAirframe, CabinProfile, CabinRowSpec, CabinSource } from "./profile";

const checkedOn = "2026-12-14";
const boeingManual = "https://www.boeing.com/content/dam/boeing/v2/airports/acaps/777-200LR-300ER-F_Rev_G.pdf";

const qatarFleet: CabinSource = {
  label: "Qatar Airways 777-200LR fleet specifications",
  url: "https://www.qatarairways.com/en/fleet/boeing-777.html",
  checkedOn,
};

const boeingCabinWidth: CabinSource = {
  label: "Boeing 777 cabin cross sections, section 2.5.2",
  url: `${boeingManual}#page=28`,
  checkedOn,
};

const b77lSources: readonly CabinSource[] = [
  { label: "Boeing 777-200LR dimensions and wing drawing, section 2.2.1", url: `${boeingManual}#page=17`, checkedOn },
  { label: "Boeing 777-200LR interior drawing, section 2.4.1", url: `${boeingManual}#page=23`, checkedOn },
  boeingCabinWidth,
];

const b77wSources: readonly CabinSource[] = [
  { label: "Boeing 777-300ER dimensions and wing drawing, section 2.2.2", url: `${boeingManual}#page=18`, checkedOn },
  { label: "Boeing 777-300ER interior drawing, section 2.4.3", url: `${boeingManual}#page=25`, checkedOn },
  boeingCabinWidth,
];

// Cabin bounds and the wing trailing edge and sweep are scaled estimates from Boeing's drawings.
const b77l: CabinAirframe = {
  lengthM: 63.73,
  cabinStartFromNoseM: 3.8,
  cabinLengthM: 49.6,
  cabinWidthM: 5.84,
  spanM: 64.8,
  wing: { leadingFromNoseM: 21.58, trailingFromNoseM: 34.7, sweepDeg: 32 },
};

const b77w: CabinAirframe = {
  lengthM: 73.86,
  cabinStartFromNoseM: 3.8,
  cabinLengthM: 59.7,
  cabinWidthM: 5.82,
  spanM: 64.8,
  wing: { leadingFromNoseM: 26.89, trailingFromNoseM: 40.2, sweepDeg: 32 },
};

function rowNumbers(first: number, last: number): number[] {
  return Array.from({ length: last - first + 1 }, (_, index) => first + index);
}

const qsuite = {
  cabinClass: "Business",
  pitchIn: 103,
  widthIn: 21,
  // Adjacent opposing rows share the longitudinal space of one published suite pitch.
  longitudinalSpacingM: 1.31,
} as const;

const qsuiteRear = ["A ", " EF ", " K"];
const qsuiteForward = [" B", "D  G", "J "];
const qatarCabinFront = ["Exits", "Galley", "Lavatories"];
const qatarBusinessBreak = ["Exits", "Galley", "Lavatory", "Accessible lavatory"];

const qsuiteRows: readonly CabinRowSpec[] = [
  { ...qsuite, number: 1, groups: qsuiteRear, rearFacing: "AEFK", featuresBefore: qatarCabinFront },
  { ...qsuite, number: 2, groups: qsuiteForward },
  { ...qsuite, number: 3, groups: qsuiteRear, rearFacing: "AEFK" },
  { ...qsuite, number: 4, groups: qsuiteForward },
  { ...qsuite, number: 5, groups: qsuiteRear, rearFacing: "AEFK" },
  { ...qsuite, number: 6, groups: qsuiteForward },
  { ...qsuite, number: 7, groups: ["  ", " EF ", "  "], rearFacing: "EF", featuresBefore: qatarBusinessBreak },
  { ...qsuite, number: 8, groups: ["A ", "D  G", " K"], rearFacing: "AK" },
  { ...qsuite, number: 9, groups: [" B", " EF ", "J "], rearFacing: "EF" },
  { ...qsuite, number: 10, groups: ["A ", "D  G", " K"], rearFacing: "AK" },
  { ...qsuite, number: 11, groups: [" B", " EF ", "J "], rearFacing: "EF" },
];

// The 276-seat chart repeats Qsuite's specifications beside the 2-2-2 Business drawing.
// The drawing gives approximate row spacing for the preview.
const qatarPairedBusinessRows: readonly CabinRowSpec[] = rowNumbers(1, 7).map((number) => ({
  number,
  cabinClass: "Business",
  groups: ["AB", "EF", "JK"],
  longitudinalSpacingM: 1.85,
  featuresBefore: number === 1 ? qatarCabinFront : number === 5 ? qatarBusinessBreak : undefined,
}));

const qatarEconomy = { cabinClass: "Economy", pitchIn: [31, 32], widthIn: [16.9, 17.4] } as const;
const qatarFullEconomy = ["ABC", "DEFG", "HJK"];
const qatarShortCenter = ["ABC", " DEF", "HJK"];

function qatarEconomyRows(frontCenterGroups: readonly string[]): CabinRowSpec[] {
  return [
    ...frontCenterGroups.map((center, index) => ({
      ...qatarEconomy,
      number: 16 + index,
      groups: ["ABC", center, "HJK"],
      featuresBefore: index === 0 ? ["Bulkhead"] : undefined,
    })),
    ...rowNumbers(19, 25).map((number) => ({ ...qatarEconomy, number, groups: qatarFullEconomy })),
    { ...qatarEconomy, number: 26, groups: ["   ", "DEFG", "   "] },
    { ...qatarEconomy, number: 27, groups: qatarShortCenter, featuresBefore: ["Lavatories", "Galley", "Exits"] },
    { ...qatarEconomy, number: 28, groups: qatarShortCenter },
    ...rowNumbers(29, 36).map((number) => ({ ...qatarEconomy, number, groups: qatarFullEconomy })),
    ...rowNumbers(37, 39).map((number) => ({ ...qatarEconomy, number, groups: qatarShortCenter })),
    { ...qatarEconomy, number: 40, groups: ["AB ", " DEF", " JK"] },
  ];
}

const siaBusiness = { cabinClass: "Business", groups: ["A", "DF", "K"], pitchIn: 51, widthIn: 28 } as const;
const siaPremium = { cabinClass: "Premium Economy", groups: ["AC", "DEFG", "HK"], pitchIn: 38 } as const;
const siaEconomy = { cabinClass: "Economy", groups: ["ABC", "DEG", "HJK"], pitchIn: 32, widthIn: 18 } as const;

export const boeingProfiles: readonly CabinProfile[] = [
  {
    id: "qatar-b77l-272",
    aircraftType: "B77L",
    aircraftName: "Boeing 777-200LR",
    operator: "Qatar Airways",
    configuration: "Qsuite · 272 seats",
    airframe: b77l,
    rows: [...qsuiteRows, ...qatarEconomyRows(["    ", " DEF", " DEF"])],
    expectedSeats: { Business: 42, Economy: 230 },
    sources: [
      {
        label: "Qatar Airways 272-seat Qsuite map and seat dimensions, page 1",
        url: "https://www.qatarairways.com/content/dam/documents/fleet/Qsuite-777-200.pdf#page=1",
        checkedOn,
      },
      {
        label: "Archive of the Qatar Airways 272-seat map",
        url: "https://web.archive.org/web/20190306044737id_/https://www.qatarairways.com/content/dam/documents/fleet/Qsuite-777-200.pdf#page=1",
        checkedOn,
      },
      qatarFleet,
      ...b77lSources,
    ],
  },
  {
    id: "qatar-b77l-276",
    aircraftType: "B77L",
    aircraftName: "Boeing 777-200LR",
    operator: "Qatar Airways",
    configuration: "276 seats",
    airframe: b77l,
    rows: [...qatarPairedBusinessRows, ...qatarEconomyRows([" DEF", " DEF", "DEFG"])],
    expectedSeats: { Business: 42, Economy: 234 },
    sources: [
      {
        label: "Qatar Airways 276-seat map and Economy seat dimensions, page 1",
        url: "https://www.qatarairways.com/content/dam/documents/fleet/Boeing-777-200LR-276-seater.pdf#page=1",
        checkedOn,
      },
      {
        label: "Archive of the Qatar Airways 276-seat map",
        url: "https://web.archive.org/web/20230522171929id_/https://www.qatarairways.com/content/dam/documents/fleet/Boeing-777-200LR-276-seater.pdf#page=1",
        checkedOn,
      },
      qatarFleet,
      ...b77lSources,
    ],
  },
  {
    id: "sia-b77w-264",
    aircraftType: "B77W",
    aircraftName: "Boeing 777-300ER",
    operator: "Singapore Airlines",
    configuration: "Four-class · 264 seats",
    airframe: b77w,
    rows: [
      { number: 1, cabinClass: "First", groups: ["A", "CD", "F"], pitchIn: 67, widthIn: 35, featuresBefore: ["Exits", "Lavatories", "Galley"] },
      ...[11, 12, 14].map((number) => ({ ...siaBusiness, number })),
      { ...siaBusiness, number: 15, featuresBefore: ["Galley", "Exits", "Lavatories"] },
      ...rowNumbers(16, 23).map((number) => ({
        ...siaBusiness,
        number,
        windowless: number === 19 || number === 21 ? "AK" : undefined,
      })),
      { ...siaPremium, number: 31, windowless: "AK", featuresBefore: ["Exits"] },
      { ...siaPremium, number: 32 },
      { ...siaPremium, number: 33 },
      { ...siaPremium, number: 34, groups: ["  ", "DEFG", "  "] },
      ...rowNumbers(41, 47).map((number) => ({ ...siaEconomy, number })),
      { ...siaEconomy, number: 48, groups: ["A C", "   ", "H K"] },
      { ...siaEconomy, number: 49, windowless: "AK", featuresBefore: ["Lavatory", "Galley", "Accessible lavatory", "Exits"] },
      ...rowNumbers(50, 60).map((number) => ({ ...siaEconomy, number })),
      { ...siaEconomy, number: 61, groups: ["A C", "DEG", "H K"] },
      { ...siaEconomy, number: 62, groups: ["   ", "   ", "H K"] },
    ],
    expectedSeats: { First: 4, Business: 48, "Premium Economy": 28, Economy: 184 },
    sources: [
      {
        label: "Singapore Airlines 777-300ER four-class seat map, page 1",
        url: "https://www.singaporeair.com/content/dam/sia/web-assets/pdfs/flying-withus/our-story/777-300ER.pdf#page=1",
        checkedOn,
      },
      {
        label: "Singapore Airlines 777-300ER fleet specifications",
        url: "https://www.singaporeair.com/en_UK/sg/flying-withus/our-story/our-fleet/boeing-777-300er/",
        checkedOn,
      },
      {
        label: "Singapore Airlines 777-300ER First, Business and Economy seat dimensions, page 2",
        url: "https://www.singaporeair.com/saar5/pdf/local/uk/taw1/SingaporeAirlinesReferencesheet2017.pdf#page=2",
        checkedOn,
      },
      {
        label: "Singapore Airlines Premium Economy pitch, Annexe A",
        url: "https://www.singaporeair.com/en_UK/sg/corporate/newsroom/press-release/2024/January-March/ne0524-240315/",
        checkedOn,
      },
      ...b77wSources,
    ],
  },
];
