import type { CabinSource } from "./profile";

export type CabinRegistration = {
  readonly registration: string;
  readonly profileId: string;
  readonly validFrom: string;
  readonly reviewBy: string;
  readonly sources: readonly CabinSource[];
};

const checkedOn = "2026-12-14";
const source = (label: string, url: string): CabinSource => ({ label, url, checkedOn });
const monitoring = (label: string, firstRegistration: string) => source(
  `MAAR · ${label}`,
  `https://www.aerothai.co.th/maar/approvals.php#:~:text=${firstRegistration.replaceAll("-", "")}`,
);

function group(
  profileId: string, registrations: readonly string[], reviewBy: string, sources: readonly CabinSource[],
): CabinRegistration[] {
  return registrations.map(registration => ({ registration, profileId, validFrom: checkedOn, reviewBy, sources }));
}

export const verifiedCabinRegistrations: readonly CabinRegistration[] = [
  ...group("scoot-a320-180", ["9V-TRO", "9V-TRP", "9V-TRT", "9V-TRU", "9V-TRV"], "2027-03-14", [
    monitoring("Scoot A320 registrations", "9V-TRO"),
    source("Scoot fleet guide · A320-200, 180 seats", "https://cdn.flyscoot.com/prod/docs/default-source/doc-agents/sales_guide.pdf#page=11"),
  ]),
  ...group("sia-a359-long-haul", ["9V-SMF"], "2027-03-14", [
    monitoring("Singapore Airlines A350 registrations", "9V-SMF"),
    source("Singapore Airlines annual report · 9V-SMF, sixth delivery", "https://www.singaporeair.com/content/dam/sia/web-assets/pdfs/about-us/information-for-investors/annual-report/annualreport1617.pdf#page=24"),
    source("Singapore Airlines · Initial 253-seat A350 deliveries", "https://www.singaporeair.com/en_UK/lk/corporate/newsroom/press-release/2016/April-June/ne1816-160526/"),
    source("Singapore Airlines · Retrofit start in the second half of 2027", "https://www.singaporeair.com/en_UK/za/corporate/newsroom/press-release/2026/oct-to-dec-2026/Next_generation_Long_Haul_cabin_products/"),
  ]),
  ...group("sia-a359-medium-haul", [
    "9V-SHA", "9V-SHB", "9V-SHC", "9V-SHD", "9V-SHE", "9V-SHF", "9V-SHG", "9V-SHH",
    "9V-SHI", "9V-SHJ", "9V-SHK", "9V-SHL", "9V-SHM", "9V-SHN", "9V-SHO", "9V-SHP",
    "9V-SHQ", "9V-SHR", "9V-SHS", "9V-SHT", "9V-SHU", "9V-SHV", "9V-SHW", "9V-SHY",
  ], "2027-03-14", [
    monitoring("Singapore Airlines A350 registrations", "9V-SHA"),
    source("Singapore Airlines · Aircraft registered for Korean services", "https://www.singaporeair.com/en_UK/kr/global_footer/imprint-kr/#:~:text=9V-SHA"),
    source("Singapore Airlines · 303-seat Medium Haul configuration", "https://www.singaporeair.com/en_UK/tw/corporate/newsroom/press-release/2018/July-September/ne3018-180906/"),
    source("Mainly Miles · Medium Haul fleet and registrations", "https://mainlymiles.com/fleet-a350-900-regional/"),
  ]),
  ...group("sia-a359-ulr", ["9V-SGA"], "2027-03-14", [
    monitoring("Singapore Airlines A350 registrations", "9V-SGA"),
    source("Singapore Airlines · First A350-900ULR delivery", "https://www.singaporeair.com/en_UK/au/corporate/newsroom/press-release/2018/July-September/ne3218-180922/"),
    source("ch-aviation · First A350-900ULR registration", "https://www.ch-aviation.com/news/71085-singapore-airlines-takes-first-ever-delivered-a350-900ulr"),
    source("Singapore Airlines · Retrofit start in the second half of 2027", "https://www.singaporeair.com/en_UK/za/corporate/newsroom/press-release/2026/oct-to-dec-2026/Next_generation_Long_Haul_cabin_products/"),
  ]),
  ...group("cathay-a35k-334", [
    "B-LXA", "B-LXB", "B-LXC", "B-LXD", "B-LXE", "B-LXF", "B-LXG", "B-LXH", "B-LXI",
    "B-LXJ", "B-LXK", "B-LXL", "B-LXM", "B-LXN", "B-LXO", "B-LXP", "B-LXQ", "B-LXR",
  ], "2027-03-14", [
    monitoring("Cathay Pacific A350-1000 registrations", "B-LXA"),
    source("Cathay Pacific · 334-seat A350-1000 fleet", "https://news.cathaypacific.com/cathay-pacific-s-first-airbus-a350-1000-arrives-at-hong-kong"),
  ]),
  ...group("sia-b77w-264", [
    "9V-SNA", "9V-SNB", "9V-SNC", "9V-SWB", "9V-SWG", "9V-SWH", "9V-SWI", "9V-SWJ",
    "9V-SWK", "9V-SWL", "9V-SWM", "9V-SWO", "9V-SWP", "9V-SWQ", "9V-SWR", "9V-SWS",
    "9V-SWT", "9V-SWU", "9V-SWV", "9V-SWW", "9V-SWY", "9V-SWZ",
  ], "2027-03-14", [
    monitoring("Singapore Airlines 777-300ER registrations", "9V-SNA"),
    source("Singapore Airlines · 264-seat 777-300ER fleet", "https://www.singaporeair.com/en_UK/gr/flying-withus/our-story/our-fleet/boeing-777-300er/"),
  ]),
];
