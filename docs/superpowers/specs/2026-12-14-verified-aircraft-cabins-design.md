# Verified cabin layouts for live aircraft

## What changes

A person selecting a live flight can open the seat map and 3D window view for the cabin installed on that aircraft when its registration can be matched to a verified layout. The first release covers five aircraft types with up to eight airline configurations. The live sidebar displays **Cabin layout unavailable** whenever there is insufficient evidence for the selected aircraft.

The tracker currently opens the same 30-row example from every aircraft. The live cabin action will use a catalog of manufacturer dimensions, official airline seat maps and independently verified registrations. The existing Demo can still open its clearly labelled example cabin. The separate 3D Follow view keeps its shared exterior aircraft model.

## Approaches

Use a small, reviewed catalog with an explicit registration match. This is the selected approach. A registration identifies the aircraft, and a documented link from that registration to a particular configuration accounts for cabins that are refitted or vary within a fleet. The catalog can ship with the app and run without a new service.

A type or airline lookup would cover more flights immediately, but one airline can use several seat maps for the same type. An airline booking seat map is useful research evidence when it can be tied to a tail and configuration. A runtime booking integration would also depend on flight dates, access and equipment assignments and is outside this release.

## Aircraft and source material

| Feed type | Aircraft and initial airline configurations | Official references |
| --- | --- | --- |
| `A320` | Airbus A320-200, Scoot 180 seats | [Airbus A320ceo dimensions](https://www.aircraft.airbus.com/en/aircraft/a320-family/a320ceo#key-figures), [Scoot A320ceo seat map](https://cdn.flyscoot.com/prod/docs/default-source/seatmap/airbus-family-seat-map_2026.pdf#page=1) |
| `A359` | Airbus A350-900, Singapore Airlines Long Haul 253 seats, Medium Haul 303 seats and ULR 161 seats | [Airbus A350 planning drawings](https://aircraft.airbus.com/sites/g/files/jlcbta126/files/2025-07/AC_A350_20250715.pdf), [Singapore Airlines A350 fleet](https://www.singaporeair.com/en_UK/us/flying-withus/our-story/our-fleet/airbus-a350-900/), [Long Haul map](https://www.singaporeair.com/saar5/pdf/OurFleet/A350-900-3classes-LongHaul.pdf#page=1), [Medium Haul map](https://www.singaporeair.com/saar5/pdf/OurFleet/A350-900-MH.pdf#page=1), [ULR map](https://www.singaporeair.com/saar5/pdf/OurFleet/A350-900-ULR.pdf#page=1) |
| `A35K` | Airbus A350-1000, Cathay Pacific 334 seats | [Airbus A350 planning drawings](https://aircraft.airbus.com/sites/g/files/jlcbta126/files/2025-07/AC_A350_20250715.pdf), [Cathay Pacific A350-1000 specifications and seat map](https://www.cathaypacific.com/cx/en_GB/flying-with-us/aircraft-and-fleet/airbus-a350/1000.html) |
| `B77L` | Boeing 777-200LR, Qatar Airways 272-seat Qsuite and 276-seat configurations | [Boeing 777 dimensions](https://www.boeing.com/commercial/777), [Boeing planning manuals](https://www.boeing.com/commercial/airports/plan-manuals), [272-seat map](https://www.qatarairways.com/content/dam/documents/fleet/Qsuite-777-200.pdf#page=1), [276-seat map](https://www.qatarairways.com/content/dam/documents/fleet/Boeing-777-200LR-276-seater.pdf#page=1) |
| `B77W` | Boeing 777-300ER, Singapore Airlines four-class 264-seat configuration | [Boeing 777 dimensions](https://www.boeing.com/commercial/777), [Boeing planning manuals](https://www.boeing.com/commercial/airports/plan-manuals), [Singapore Airlines 777-300ER fleet specifications](https://www.singaporeair.com/en_UK/gr/flying-withus/our-story/our-fleet/boeing-777-300er/), [Singapore Airlines 777-300ER seat map](https://www.singaporeair.com/saar5/pdf/OurFleet/777-300ER.pdf#page=1) |

Use Qatar Airways for the 777-200LR because the airline publishes complete, configuration-specific charts for both cabins. Each catalog entry represents one configuration. Record the source URL, applicable model or cabin version, date checked and page or section for each dimension, seat map and registration claim. Redraw the seat layout from the documented positions using the app’s own controls and geometry. Keep A320neo, freighters, other operators and new retrofit configurations outside the initial catalog. [Qatar Airways 777 fleet](https://www.qatarairways.com/en/fleet/boeing-777.html), [Singapore Airlines A350 retrofit announcement](https://www.singaporeair.com/en_UK/za/corporate/newsroom/press-release/2026/oct-to-dec-2026/Next_generation_Long_Haul_cabin_products/)

## How a live flight qualifies

The reviewed cabin catalog stores manufacturer geometry and airline configurations. A separate registration table connects a registration to one configuration for a documented period. A current operator source can establish the link directly. A current authoritative registration source can also establish the aircraft identity if current official airline evidence unambiguously assigns that specific aircraft or its identifiable subfleet to one configuration. A registration record by itself establishes aircraft identity. A published seat map by itself establishes the layout.

Each registration entry records the supporting sources, the effective start and a review deadline, or an earlier effective end where known. Deadlines reflect the age of the evidence and any known change dates. A retrofit, equipment change, conflicting evidence or expired record suspends the match until reviewed. Missing evidence leaves the registration out of the live table. Scoot’s published 9V-TAZ conversion illustrates why an old tail list cannot establish installed seats. [CAAS Singapore Aircraft Register](https://www.caas.gov.sg/industry/aircraft-operators/certificate-of-registration/#singapore-aircraft-register), [Scoot aircraft conversion announcement](https://flyscootprod.blob.core.windows.net/prod-src/docs/default-source/doc-pr/20200824__media_release.pdf#page=1)

The source chain for an initial live match is established for 9V-SWI. The Monitoring Agency for Asia Region lists it under Singapore Airlines as `B77W`, with monitoring in November 2026. Singapore Airlines publishes the 264-seat configuration for its 777-300ER fleet. The tracker observed that tail as `SIA892` in Singapore live traffic on 14 December 2026 at 11:59 SGT. Cathay Pacific’s B-LXA has a similar source chain for the airline’s 334-seat A350-1000 configuration. Recheck the references before adding either match to production. [MAAR Singapore Airlines record](https://www.aerothai.co.th/maar/approvals.php#:~:text=9VSWI), [Singapore Airlines 777-300ER fleet specifications](https://www.singaporeair.com/en_UK/gr/flying-withus/our-story/our-fleet/boeing-777-300er/), [MAAR Cathay Pacific record](https://www.aerothai.co.th/maar/approvals.php#:~:text=BLXA), [Cathay Pacific A350-1000 fleet configuration](https://news.cathaypacific.com/cathay-pacific-s-first-airbus-a350-1000-arrives-at-hong-kong)

Resolve the registration from the selected live observation. Normalize case, spaces and hyphens for lookup while preserving the published registration for display. Validate normalized keys for collisions before publishing. Require one active match and a complete, verified configuration. Cross-check any reported aircraft type against the profile. A missing type can use the verified registration, while a conflicting type, missing registration, unsupported configuration, invalid source period or ambiguous match leads to **Cabin layout unavailable**. A callsign, flight number, airline or aircraft type by itself cannot enable the action. Use the same eligibility result for the sidebar and the dialog. If the app changes to another aircraft or the match becomes invalid while the dialog is open, close the dialog and show the new sidebar state.

## Seat map and 3D preview

The sidebar keeps **Explore cabin** in the selected aircraft’s detail panel when a match exists. Show the airline and configuration next to it. In the dialog, show the aircraft registration, cabin configuration, seat selection and reference links. The unavailable state occupies the same place in the sidebar.

```text
Live → Selected aircraft → Cabin
Singapore Airlines · A350-900 Medium Haul
[ Explore cabin ]

Live → Selected aircraft → Cabin
Cabin layout unavailable
```

Store the physical model in metres. Use official Airbus and Boeing figures and drawings for the available fuselage, cabin and wing dimensions, tied to the correct variant. Use each airline’s map for deck layout, class sections, real row numbers and seat letters, seat groups and aisles, and gaps for exits, galleys, lavatories or unoccupied positions where shown. Preserve irregular rows and the single- or twin-aisle arrangement. A source seat map establishes the reported arrangement. Physical distances come from published dimensions or drawings. Apply published dimensions such as Scoot’s 17.8-inch seat width and the applicable row pitch and preserve ranges as ranges. [Scoot A320ceo seat map](https://cdn.flyscoot.com/prod/docs/default-source/seatmap/airbus-family-seat-map_2026.pdf#page=1)

Keep measurements and inferred placement distinct in the catalog. Where exact seat pitch, width, window alignment, bulkhead offsets or furnishing shapes are unpublished, use source-constrained illustrative geometry for the preview. Mark it **Some 3D details are approximate** and display numeric specifications only where published for that configuration. An officially marked windowless seat still opens the 3D seat preview, with window mode unavailable. The 3D scene also uses the same sourced seat and wing coordinates to put the viewpoint in the selected row and on the correct side. Exterior scenery remains illustrative. [Cathay Pacific A350-1000 seat information](https://www.cathaypacific.com/cx/en_GB/flying-with-us/aircraft-and-fleet/airbus-a350/1000.html)

Give the selected seat a stable label from the published map and retain it when returning from the preview. Keep keyboard focus and phone touch controls usable on the wider aircraft. Scroll the map horizontally if needed while preserving visual aisle and row alignment. The existing seat dialog remains the entry point and a map remains available if the device cannot render 3D.

## Acceptance checks

- Validate all five types and each included configuration against source seat counts by class, representative irregular or skipped rows, seat letters, documented windowless seats and physically valid dimensions. Distinguish published values from placement estimates in both the data and the visible specifications.
- Verify registration normalization, an absent live type with a verified registration, a reported type conflict, missing or unmatched registrations, expired or conflicting evidence and two registrations with the same type resolving to different layouts. Keep test registrations out of production data.
- In Playwright, select live-feed fixtures through the normal sidebar. Verify a single-aisle cabin and a twin-aisle cabin on desktop and phone, seat selection and Back, the window view and an officially marked windowless seat, the no-WebGL fallback, an unsupported aircraft and a selection change while the cabin is open. Save desktop and phone screenshots.
- Before calling the live release complete, verify **Explore cabin** for at least one eligible aircraft in the real feed and **Cabin layout unavailable** for an unmatched live aircraft. Record the number of registrations backed by current evidence for each configuration. A configuration without verified tails remains unavailable in live traffic and can be exercised with a fixture.

## Implementation choices

The implementation plan can choose the catalog file format, mesh construction details and phone scrolling behavior within the constraints above. Reuse the existing dialog and rendering path and keep the tracker’s current traffic feed. Source updates can be reviewed as catalog changes, including adding, retiring or replacing registrations and configuration records.
