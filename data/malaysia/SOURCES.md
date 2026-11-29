# Malaysian airport catalogue

The catalogue contains 62 civilian fixed-wing aerodromes, including private airfields and military-operated fields with published civil access. It covers 29 in Peninsular Malaysia, 19 in Sarawak, 13 in Sabah, and one in Labuan. The records are map locations. Access and flight schedules depend on the operator.

## Inventory

- The primary register is CAAM AIP AMDT 04/26, effective 3 November 2026 and checked on 29 November 2026. The catalogue represents 60 of the 65 locations in AD 1.3. AD 4.1 adds Kapit, while GEN 2.4 and the university operator's fact sheet establish Batu Pahat's Tanjung Laboh Airport. AD 1.1 and individual AD 2 pages confirm civil access by prior permission at some military-operated fields. [Effective issue index][aip] · [AD 1.3][ad13] · [AD 4.1][ad41] · [GEN 2.4][gen24] · [AD 1.1][ad11] · [Gong Kedak AD 2][gong] · [Tanjung Laboh operator fact sheet][uthm]
- All 39 named facilities in the Ministry of Transport's embedded map are present. The map has six international airports, 15 domestic airports, and 18 STOLports. The page's headline counts 16 domestic airports. The catalogue also includes Bintulu, Kerteh, and Tanjung Manis, which appear in the national aviation commission's 42-airport inventory alongside the 39 mapped facilities. [Ministry airport list][mot] · [Embedded map][mot-map] · [MAVCOM annual report 2023, figure 3.1][mavcom]
- All 19 STOLports in CAAM Safety Information 02/2026 are present. That list includes Lahad Datu and Tanjung Manis and classifies Mukah differently from the Ministry's map. The current list and AD 4.1 retain Kapit for notified movements. The older rural air service profile describes it as unused. [Safety Information 02/2026, table 2-1][stol] · [AD 4.1][ad41] · [Rural air service profiles][ras]

## Source discrepancies

| Location | Catalogue decision |
| --- | --- |
| Long Akah and Long Banga | The current AD 2 and GEN 2.4 assign WBGA to Long Akah and WBGL to Long Banga. OurAirports assigns WBGL to Long Akah, uses MY-LBP for Long Banga, and uses WBGA for a different location called Long Atip. Coordinates and IATA codes come from the rows matched by name and location. [Long Akah AD 2][akah] · [Long Banga AD 2][banga] |
| Kuala Penyu and Pamol | Use WBKU for Kuala Penyu, which appears as WMKU in AD 1.3. Use WBKP for Pamol, which appears without a code as Tungud/Pamol in AD 1.3. Both assignments come from AD 4.1 and GEN 2.4. [AD 1.3][ad13] · [AD 4.1][ad41] · [GEN 2.4][gen24] |
| Jeroco | The AIP publishes the airfield without a location indicator. The stable ID is the OurAirports identifier `my-0016`. Both published-code fields are null. [AD 1.3][ad13] · [AD 4.1][ad41] |
| Bidor and Telupid | AD 1.3 lists both. The current AD 4.1 omits their details. Both use OurAirports locations, and the Ministry's historical maps corroborate the names and approximate locations. [AD 1.3][ad13] · [Peninsular map][mot-peninsula] · [Sabah map][mot-sabah] |
| KLIA and Mukah | KLIA terminals share one airport record, WMKK/KUL. WBGK/MKM identifies the current Mukah airport west of the old Mukah STOLport. [KLIA AD 2][klia] · [Mukah AD 2][mukah] |

The five excluded AD 1.3 entries are Benta, Bentong, and Kroh, whose AD 4.1 remarks restrict them to military helicopters, Lumut heliport, and Temerloh military airfield. Butterworth, Gong Kedak, Grik, Kluang, and Taiping remain because the AIP publishes procedures for civil access. [AD 1.1][ad11] · [AD 1.3][ad13] · [AD 4.1][ad41] · [Gong Kedak AD 2][gong]

Other AD 4.1 exclusions are Kota Belud military airfield, Sepulot, which is closed to fixed-wing aircraft, Meligan, Pandewan, and Sook, which are military helicopter sites, and Paramudu, which is closed to public transport with no current civilian fixed-wing use confirmed. [AD 4.1][ad41]

Historic, closed, planned, and community-only records lack the current evidence required for inclusion. An aviation location indicator by itself does not establish an active aerodrome, as with Sahabat and Labis. The Layang-Layang naval airstrip is outside the current civilian register. The resort whose charter served the island lost its tourism licence in January 2025. [GEN 2.4][gen24] · [Tourism ministry notice][resort]

## Coordinate reuse and verification

Coordinates and IATA codes come from the public-domain OurAirports snapshot dated 29 November 2026, with coordinates rounded to six decimal places. Belaga and Long Semado use CC0 Wikidata coordinates that agree with CAAM AD 4.1. The Ministry map is a coverage cross-check. [OurAirports data terms][oa-terms] · [Pinned OurAirports CSV][oa-csv] · [Wikidata licensing][wikidata] · [Belaga, revision 2569624565][belaga] · [Long Semado, revision 2570732196][semado]

Run `python3 scripts/verify_malaysia_airports.py` from the repository root. The check compares the shipped IDs with the reconciled inventory and verifies codes, regional coordinate bounds, and the Long Akah and Long Banga assignments.

[aip]: https://aip.caam.gov.my/aip/eAIP/history-en-MS.html
[ad11]: https://aip.caam.gov.my/aip/eAIP/2026-11-03/html/eAIP/WM-AD-1.1-en-MS.html
[ad13]: https://aip.caam.gov.my/aip/eAIP/2026-11-03/html/eAIP/WM-AD-1.3-en-MS.html
[ad41]: https://aip.caam.gov.my/aip/eAIP/2026-11-03/html/eAIP/WM-AD-4.1-en-MS.html
[gen24]: https://aip.caam.gov.my/aip/eAIP/2026-11-03/html/eAIP/WM-GEN-2.4-en-MS.html
[gong]: https://aip.caam.gov.my/aip/eAIP/2026-11-03/html/eAIP/WM-AD-2.WMGK-en-MS.html
[akah]: https://aip.caam.gov.my/aip/eAIP/2026-11-03/html/eAIP/WM-AD-2.WBGA-en-MS.html
[banga]: https://aip.caam.gov.my/aip/eAIP/2026-11-03/html/eAIP/WM-AD-2.WBGL-en-MS.html
[klia]: https://aip.caam.gov.my/aip/eAIP/2026-11-03/html/eAIP/WM-AD-2.WMKK-en-MS.html
[mukah]: https://aip.caam.gov.my/aip/eAIP/2026-11-03/html/eAIP/WM-AD-2.WBGK-en-MS.html
[uthm]: https://aerohub.uthm.edu.my/index.php/department/airport/airport-fact-sheet
[mot]: https://www.mot.gov.my/en/aviation/infrastructure/list-of-airports
[mot-map]: https://www.google.com/maps/d/embed?mid=1ctGjOfM7S9ZVOLhmG870rP_JC1LgBws
[mot-peninsula]: https://www.mot.gov.my/my/Peta/Lokasi%20Lapangan%20Terbang%20Semenanjung%20Malaysia.pdf
[mot-sabah]: https://www.mot.gov.my/my/Peta/Lokasi%20Lapangan%20Terbang%20Sabah.pdf
[mavcom]: https://www.caam.gov.my/wp-content/uploads/2025/07/MAVCOM_ENGAR2023.pdf#page=23
[stol]: https://www.caam.gov.my/wp-content/uploads/2026/03/SI-02_2026-Safety-Measures-and-Certification-Preparedness-for-STOLport-Operators-in-Malaysia.pdf#page=2
[ras]: https://www.caam.gov.my/industry/public-service-obligations/know-your-ras-destinations/
[resort]: https://www.motac.gov.my/en/cancellation-of-the-license-of-kite-layang-island-resort-sdn-bhd-license-no-2992/
[oa-terms]: https://ourairports.com/data/
[oa-csv]: https://raw.githubusercontent.com/davidmegginson/ourairports-data/6ad5c76c6d890471a65c873b440adfff75befd54/airports.csv
[wikidata]: https://www.wikidata.org/wiki/Wikidata:Licensing
[belaga]: https://www.wikidata.org/w/index.php?oldid=2569624565
[semado]: https://www.wikidata.org/w/index.php?oldid=2570732196
