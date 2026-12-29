import type { CabinAirframe, CabinProfile, CabinRowSpec, CabinSource } from "./profile";

const checkedOn = "2026-12-14";
const siaMaps = "https://www.singaporeair.com/content/dam/sia/web-assets/pdfs/flying-withus/our-story";
const a320Planning = "https://mediaassets.airbus.com/pm_38_916_916266-iujedqawwy.pdf?fileName=aca32001-jul-2026-2.pdf";
const a350Planning = "https://mediaassets.airbus.com/pm_38_916_916746-gxtwm2qvq4.pdf?fileName=a350-aircraft-characteristics-airport-and-maintenance-planning.pdf";

function source(label: string, url: string): CabinSource {
  return { label, url, checkedOn };
}

const a350900Dimensions = source(
  "Airbus A350-900 key figures, length and span",
  "https://www.aircraft.airbus.com/en/aircraft/a350/a350-900#key-figures",
);
const a350CabinWidth = source(
  "Airbus A350 cabin width, January 2022 family figures, p. 28",
  "https://www.airbus.com/sites/g/files/jlcbta136/files/2022-02/Airbus-family-figures-booklet.pdf#page=28",
);
const a350900Wing = source("Airbus A350-900 scaled drawing, p. 508 (wing estimate)", `${a350Planning}#page=508`);
const a350900CabinStart = source("Airbus A350-900 interior plan, p. 82 (cabin start estimate)", `${a350Planning}#page=82`);

const a350900: CabinAirframe = {
  lengthM: 66.8,
  cabinStartFromNoseM: 5.4,
  cabinLengthM: 51.04,
  cabinWidthM: 5.61,
  spanM: 64.75,
  wing: { leadingFromNoseM: 22, trailingFromNoseM: 35.8, sweepDeg: 35 },
};

const a3501000: CabinAirframe = {
  lengthM: 73.78,
  cabinStartFromNoseM: 5.1,
  cabinLengthM: 58.03,
  cabinWidthM: 5.61,
  spanM: 64.75,
  wing: { leadingFromNoseM: 25.5, trailingFromNoseM: 39.3, sweepDeg: 35 },
};

function rows(from: number, to: number, seats: Omit<CabinRowSpec, "number">): CabinRowSpec[] {
  return Array.from({ length: to - from + 1 }, (_, index) => ({ ...seats, number: from + index }));
}

const scootEconomy = { cabinClass: "Economy", groups: ["ABC", "DEF"], widthIn: 17.8 } as const;
const siaLongBusiness = { cabinClass: "Business", groups: ["A", "DF", "K"], widthIn: 28, pitchIn: 60 } as const;
const siaMediumBusiness = { cabinClass: "Business", widthIn: [20, 26] } as const;
// The medium-haul map shows each seat alternating with its side console.
const siaBusinessInboard = { ...siaMediumBusiness, groups: [" A", " DF ", "K "] };
const siaBusinessOutboard = { ...siaMediumBusiness, groups: ["A ", "D  F", " K"] };
const premiumEconomy = { cabinClass: "Premium Economy", groups: ["AC", "DEFG", "HK"] } as const;
const siaPremium = { ...premiumEconomy, widthIn: 19, pitchIn: 38 };
const economy = { cabinClass: "Economy", groups: ["ABC", "DEG", "HJK"] } as const;
const siaEconomy = { ...economy, widthIn: 18, pitchIn: 32 };
const cathayBusiness = { cabinClass: "Business", groups: ["A", "DG", "K"] } as const;
const cathayPremium = { ...premiumEconomy, pitchIn: 40 };

export const airbusProfiles: readonly CabinProfile[] = [
  {
    id: "scoot-a320-180",
    aircraftType: "A320",
    aircraftName: "Airbus A320-200",
    operator: "Scoot",
    configuration: "180 seats",
    airframe: {
      lengthM: 37.57,
      cabinStartFromNoseM: 4.3,
      cabinLengthM: 27.51,
      cabinWidthM: 3.70,
      spanM: 34.10,
      wing: { leadingFromNoseM: 12.5, trailingFromNoseM: 19, sweepDeg: 27 },
    },
    rows: [
      { ...scootEconomy, number: 1, pitchIn: 45.6, featuresBefore: ["Exits", "Galley", "Lavatory"] },
      ...rows(2, 6, { ...scootEconomy, pitchIn: 29 }),
      ...rows(7, 11, { ...scootEconomy, pitchIn: 28 }),
      { ...scootEconomy, number: 12, pitchIn: 39, featuresBefore: ["Overwing exits"] },
      { ...scootEconomy, number: 13, pitchIn: 38, featuresBefore: ["Overwing exits"] },
      ...rows(14, 30, { ...scootEconomy, pitchIn: 28 }),
    ],
    expectedSeats: { Economy: 180 },
    sources: [
      source("Scoot A320ceo seat map and seat dimensions, p. 1", "https://cdn.flyscoot.com/prod/docs/default-source/seatmap/airbus-family-seat-map_2026.pdf#page=1"),
      source("Airbus A320ceo key figures, cabin dimensions", "https://www.aircraft.airbus.com/en/aircraft/a320-family/a320ceo#key-figures"),
      source("Airbus A320-200 wingtip fence drawings, pp. 44–45 (span and wing estimate)", `${a320Planning}#page=44`),
      source("Airbus A320-200 high-density plan, p. 69 (cabin start estimate)", `${a320Planning}#page=69`),
    ],
  },
  {
    id: "sia-a359-long-haul",
    aircraftType: "A359",
    aircraftName: "Airbus A350-900",
    operator: "Singapore Airlines",
    configuration: "Long Haul",
    airframe: a350900,
    rows: [
      { ...siaLongBusiness, number: 11, featuresBefore: ["Exits", "Galley", "Lavatory"] },
      { ...siaLongBusiness, number: 12 },
      ...rows(14, 17, siaLongBusiness),
      { ...siaLongBusiness, number: 18, groups: [" ", "DF", " "] },
      { ...siaLongBusiness, number: 19, featuresBefore: ["Exits", "Galley", "Lavatories"] },
      ...rows(20, 22, siaLongBusiness),
      { ...siaPremium, number: 31, pitchIn: undefined },
      ...rows(32, 33, siaPremium),
      ...rows(41, 45, siaEconomy),
      { ...siaEconomy, number: 46, groups: ["ABC", "   ", "HJK"] },
      { ...siaEconomy, number: 47, groups: [" BC", "DEG", "HJ "], pitchIn: undefined, featuresBefore: ["Exits", "Lavatories"] },
      { ...siaEconomy, number: 48, pitchIn: undefined },
      ...rows(49, 61, siaEconomy),
      { ...siaEconomy, number: 62, groups: ["   ", "DEG", "   "] },
    ],
    expectedSeats: { Business: 42, "Premium Economy": 24, Economy: 187 },
    sources: [
      source("Singapore Airlines A350-900 Long Haul 253-seat map, p. 1", `${siaMaps}/A350-900-3classes-LongHaul.pdf#page=1`),
      source("AeroLOPA, Long Haul 253-seat row pitch and seat widths", "https://gregor-milne.format.com/sq-359-lh"),
      a350900Dimensions, a350CabinWidth, a350900Wing, a350900CabinStart,
    ],
  },
  {
    id: "sia-a359-medium-haul",
    aircraftType: "A359",
    aircraftName: "Airbus A350-900",
    operator: "Singapore Airlines",
    configuration: "Medium Haul",
    airframe: a350900,
    rows: [
      { ...siaBusinessInboard, number: 11, featuresBefore: ["Exits", "Galley", "Lavatory"] },
      { ...siaBusinessOutboard, number: 12 },
      { ...siaBusinessInboard, number: 14 },
      { ...siaBusinessOutboard, number: 15 },
      { ...siaBusinessInboard, number: 16 },
      { ...siaBusinessOutboard, number: 17 },
      { ...siaBusinessInboard, number: 18 },
      { ...siaBusinessInboard, number: 19, featuresBefore: ["Exits", "Lavatory"] },
      { ...siaBusinessOutboard, number: 20 },
      { ...siaBusinessInboard, number: 21 },
      ...rows(41, 54, siaEconomy),
      { ...siaEconomy, number: 55, groups: [" BC", "DEG", "HJ "], pitchIn: undefined, featuresBefore: ["Exits", "Lavatories"] },
      { ...siaEconomy, number: 56, pitchIn: undefined },
      ...rows(57, 68, siaEconomy),
      { ...siaEconomy, number: 69, groups: [" BC", "DEG", "HJK"] },
      { ...siaEconomy, number: 70, groups: [" BC", "DEG", "   "] },
    ],
    expectedSeats: { Business: 40, Economy: 263 },
    sources: [
      source("Singapore Airlines A350-900 Medium Haul 303-seat map, p. 1", `${siaMaps}/A350-900-MH.pdf#page=1`),
      source("Singapore Airlines Medium Haul cabin products", "https://www.singaporeair.com/en_UK/jp/corporate/newsroom/press-release/2018/October-December/ne4218-181218/"),
      source("Aviation A2Z, Medium Haul seat specifications", "https://aviationa2z.com/index.php/2026/06/08/singapore-airlines-to-fly-boeing-737-max-8-to-manila/#a350-mh-and-737-8-max-compared"),
      a350900Dimensions, a350CabinWidth, a350900Wing, a350900CabinStart,
    ],
  },
  {
    id: "sia-a359-ulr",
    aircraftType: "A359",
    aircraftName: "Airbus A350-900",
    operator: "Singapore Airlines",
    configuration: "Ultra Long Range",
    airframe: a350900,
    rows: [
      { ...siaLongBusiness, number: 10, groups: ["A", "  ", " "], featuresBefore: ["Exits"] },
      ...rows(11, 12, siaLongBusiness),
      ...rows(14, 16, siaLongBusiness),
      { ...siaLongBusiness, number: 17, groups: [" ", "DF", " "] },
      { ...siaLongBusiness, number: 19, featuresBefore: ["Exits", "Galley", "Lavatories"] },
      ...rows(20, 29, siaLongBusiness),
      { ...siaPremium, number: 31, pitchIn: undefined, featuresBefore: ["Exits", "Accessible lavatory"] },
      ...rows(32, 39, siaPremium),
      ...rows(40, 42, { ...siaPremium, groups: [" C", "DEFG", "H "] }),
      { ...siaPremium, number: 43, groups: ["  ", "DEFG", "  "] },
    ],
    expectedSeats: { Business: 67, "Premium Economy": 94 },
    sources: [
      source("Singapore Airlines A350-900 Ultra Long Range 161-seat map, p. 1", `${siaMaps}/A350-900-ULR.pdf#page=1`),
      source("AeroLOPA, A350-900ULR solo seat numbers", "https://www.aerolopa.com/sq-359-ulr"),
      source("Route Explorer, A350-900ULR pitch and widths", "https://route-explorer.com/seatmaps/singapore-airlines/sq-359-ulr"),
      a350900Dimensions, a350CabinWidth, a350900Wing, a350900CabinStart,
    ],
  },
  {
    id: "cathay-a35k-334",
    aircraftType: "A35K",
    aircraftName: "Airbus A350-1000",
    operator: "Cathay Pacific",
    configuration: "334 seats",
    airframe: a3501000,
    rows: [
      { ...cathayBusiness, number: 11, groups: [" ", "DG", " "], featuresBefore: ["Exits", "Galley", "Lavatories"] },
      { ...cathayBusiness, number: 12 },
      ...rows(14, 23, cathayBusiness),
      { ...cathayPremium, number: 30, featuresBefore: ["Exits", "Galley", "Lavatories"] },
      ...rows(31, 33, cathayPremium),
      { ...economy, number: 39, groups: ["   ", "DEG", "   "] },
      ...rows(40, 49, economy),
      { ...economy, number: 59, groups: [" AC", "DEG", "HK "], windowless: "AK", featuresBefore: ["Exits", "Lavatories", "Accessible lavatory"] },
      ...rows(60, 76, economy),
      { ...economy, number: 77, groups: ["   ", "DEG", "   "] },
    ],
    expectedSeats: { Business: 46, "Premium Economy": 32, Economy: 256 },
    sources: [
      source("Cathay Pacific A350-1000 seating plan and windowless seats", "https://www.cathaypacific.com/cx/en_GB/flying-with-us/aircraft-and-fleet/airbus-a350/1000.html"),
      source("Cathay Pacific A350 Premium Economy seat pitch", "https://www.cathaypacific.com/cx/en_GB/flying-with-us/aircraft-and-fleet/a350-experience/premium-economy.html"),
      source("Airbus A350-1000 key figures", "https://www.aircraft.airbus.com/en/aircraft/a350/a350-1000#key-figures"),
      a350CabinWidth,
      source("Airbus A350-1000 scaled drawing, p. 509 (wing estimate)", `${a350Planning}#page=509`),
      source("Airbus A350-1000 interior plan, p. 84 (cabin start estimate)", `${a350Planning}#page=84`),
    ],
  },
];
