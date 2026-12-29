# Verified aircraft cabins implementation plan

> **For agentic workers:** Use the approved design and implement the tasks in order where they share files.

**Goal** Show the documented seat map and 3D seat view for live aircraft with a verified registration.

**Architecture** A typed configuration records official dimensions, seat groups by row and source references. The registration lookup supplies a single eligibility result to the sidebar and dialog. A layout derived from the configuration supplies positions to the seat map and the existing Cesium preview.

**Tech stack** React, TypeScript, Cesium, Vitest, Playwright and GitHub Pages.

**Spec** [Verified cabin layouts](../specs/2026-12-14-verified-aircraft-cabins-design.md)

## Constraints

- Use manufacturer dimensions and official airline seat maps. Render only a verified registration in Live.
- Use **Cabin layout unavailable** when evidence is missing, expired or contradictory.
- Retain the Demo example. Use **Some 3D details are approximate** for illustrative parts of the verified preview.
- Verify at least one matched and one unmatched aircraft using real traffic. Exercise both on desktop and phone and capture screenshots before opening the PR.

## 1. Source and validate configurations

- [x] Add the catalog contract in `frontend/src/cabin/profile.ts` and the configuration data in `airbusProfiles.ts` and `boeingProfiles.ts`.
- [x] Transcribe the five types and their eight seat maps. Record sources and separate published seat sizes from estimated positions.
- [x] Test seat count by class, unique seat IDs, skipped and irregular rows, width and pitch values, and the Cathay Pacific windowless seats in `profiles.test.ts`.

## 2. Match the selected aircraft

- [x] Write tests for case and hyphens, type disagreement, missing type, missing or ambiguous registration, and expired evidence.
- [x] Implement `resolveCabin` in `frontend/src/cabin/catalog.ts`. Require a current dated match and an existing profile. Keep fixtures separate from production records.
- [x] Use that result in `App.tsx` and `AircraftDetails.tsx`. Close an open cabin when its aircraft or eligibility changes.

## 3. Use the configuration in the cabin viewer

- [x] Keep the Demo as one profile. Derive physical row positions, aisle positions, windows, seat geometry and wing placement from the selected profile.
- [x] Use the derived layout in `CabinDialog`, `CabinPreview`, `CabinScene` and `CabinMeshes`. Keep map scroll, keyboard navigation, focus, and the WebGL fallback.
- [x] Check a twin-aisle map on a phone, windowless seats, switching selected aircraft and reselecting a seat after Back.

## 4. Verify the production build

- [x] Run the frontend unit suite and build for GitHub Pages.
- [x] Run the Pages Playwright checks with controlled observations for edge cases.
- [x] Use the real public feed with the Pages build. Verify matched and unmatched registrations on both devices and capture the results.
