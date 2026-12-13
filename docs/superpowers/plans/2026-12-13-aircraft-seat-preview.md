# Aircraft seat preview implementation plan

> **For agentic workers:** Use subagent-driven development for implementation and an independent review. Steps use checkboxes.

**Goal** Add one example cabin where someone can pick a seat and look out from its viewpoint.

**Architecture** The aircraft card opens a dialog that owns seat selection. A single cabin dataset supplies the map and a separate Cesium scene. Load the scene on demand and destroy it on exit.

**Tech stack** React, TypeScript, Cesium, and Playwright.

**Spec** [Approved aircraft seat preview](../specs/2026-12-13-aircraft-seat-preview-design.md)

## Constraints

- Keep the labels **Example cabin** and **Illustrative cabin and scenery** in the approved views.
- Provide one example A320-style layout in Live and Demo. The preview uses illustrative scenery. It needs no backend changes.
- Keep the map available when the 3D scene cannot open.

## Review focus

- A phone user returns to their selected seat and the same scroll position.
- Selecting a new seat restores the forward angle without recreating the scene.
- A keyboard user can exit the cabin without activating tracker shortcuts.
- A lost WebGL context leaves the map and seat details usable.
- Reopening the dialog starts a fresh visit and returns to the same tracker flow.

## Task 1. Cabin data and selection

**Files** `frontend/src/cabin/layout.ts`, `frontend/src/cabin/CabinDialog.tsx`, `frontend/src/cabin/cabin.css`, `frontend/src/App.tsx`, and `frontend/src/components/AircraftDetails.tsx`.

- [ ] Run the new Playwright flow against the base to confirm **Explore cabin** is absent.
- [ ] Define `CabinSeat` with the row and seat ID, seated eye point, nearest window, and seat and wing labels. Use aircraft-local metres with X to the right, Y forward, and Z up.
- [ ] Add **Explore cabin** to the aircraft card. Use a modal dialog with one selected seat and a seat-map or preview step. Retain the seat map in that dialog so it keeps its scroll position.
- [ ] Run type checking and the seat-map and keyboard checks.

## Task 2. Seat preview and window view

**Files** `frontend/src/cabin/CabinPreview.tsx`, `frontend/src/cabin/CabinScene.ts`, and `frontend/src/cabin/CabinMeshes.ts`.

- [ ] Build an original cabin and an illustrative view from the seat and window coordinates. The scene renders into a dedicated canvas. `CabinPreview` consumes a `CabinSeat`.
- [ ] Start the camera facing forward. Drag, arrow keys, and the window button rotate it from the seat eye point. Reset restores the forward orientation. A desktop seat change updates the camera without recreating the scene.
- [ ] Show preview loading and failure states, including a lost WebGL context. Clean up the scene when the preview closes.
- [ ] Run the desktop and phone cases and check the rendered window direction for left, right, and aisle seats.

## Task 3. Verify the release

**Files** `frontend/e2e/cabin-pages.spec.ts` and `frontend/playwright.pages.config.ts`.

- [ ] Open the built Pages app in Demo and select `SYN 103`. Check 12A, 12F, and 12C, and compare the visible camera views. Check touch, desktop input, focus, and the WebGL fallback.
- [ ] Capture the seat map and a window preview on desktop and phone.
- [ ] Run `sh scripts/verify-feature.sh` with the project Python environment. Run the hosted Pages checks with the repository fixture configuration.
- [ ] Review the diff, commit the verified work, and open a PR.
