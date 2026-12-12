# Aircraft seat preview

Proposed for approval on 13 December 2026.

## Goal

Let people exploring a selected aircraft choose a seat on a cabin map and look around from that seat. The [OmenLabz reel](https://www.instagram.com/reel/Dg0S-CCNggJ/) shows the interaction to preserve. The seat you pick determines where the camera sits and what you can see through the window.

The first release uses one original, illustrative A320-style cabin with six seats per row. Display **Example cabin** in both views and **Illustrative cabin and scenery** in the preview. This feature is for exploring seat positions. Airline-specific layouts, seat availability, booking, and live scenery belong outside this release.

## Approaches

| Approach | What you get | Trade-off |
| --- | --- | --- |
| Two-dimensional seat map | A seat position, window or aisle label, and relation to the wing | Takes less work and leaves the sightline to the imagination |
| Two-dimensional seat map and 3D preview | A clear seat picker and a camera at the selected seat | Needs one cabin scene and accessible camera controls |
| Full 3D cutaway and preview | Direct seat selection inside a rotatable cabin | Adds 3D picking, camera transitions, and more work for touch users |

The user selected the seat map and 3D preview. Use the same seat map on desktop and phone.

## What the user sees

1. Select an aircraft in Live or Demo and choose **Explore cabin** in its details. The dialog opens on the seat map, with the aircraft nose at the top, an aisle down the middle, and the rows over the wing marked.
2. Select a seat by touch, mouse, or keyboard. Show its number, window, middle, or aisle position, and relation to the wing. The button **Preview from 12A** uses the selected seat number.
3. Open the preview. Start at seated eye height facing forward. Drag or use the arrow keys with focus in the preview to look around. **Look toward window** turns the camera toward the nearest window from the selected seat. From a middle or aisle seat, other seats and the cabin can block part of that view. **Reset view** restores the forward angle.
4. **Back to seat map** returns to the same highlighted seat. **Close cabin** or Escape closes the dialog and returns focus to **Explore cabin** when it is still available. Closing the dialog restores the tracker view. A new visit starts on the seat map.

On desktop the map stays beside the preview. Choosing a different seat moves the camera to that seat and restores the forward angle. On phones the dialog fills the screen and shows one view at a time. The map keeps its scroll position when you go back. Reduced-motion settings remove animated camera moves. If 3D is unavailable, show **3D preview unavailable** and keep the seat map and seat labels usable.

~~~text
Example cabin                 Close cabin
Nose
     A  B  C     D  E  F
11   ·  ·  ·     ·  ·  ·
12  [A] ·  ·     ·  ·  ·  Wing
13   ·  ·  ·     ·  ·  ·

12A · Left window · Over the wing
[Preview from 12A]

Example cabin · Seat 12A      Back to seat map
Illustrative cabin and scenery
[Look toward window]  [Reset view]
~~~

## How it fits the tracker

The current feed supplies a reported aircraft type. Follow mode uses an A320 exterior as a representative model for airliners. Give the example cabin its own scene in local aircraft coordinates and present the same label for every aircraft. [Aircraft follow reference](../../tracker-reference.md#aircraft-follow-and-regions)

Use one local cabin dataset for the map and the preview. It describes each seat's identifier, row, position in the row, and seated eye point. It also describes window locations and where the wing sits relative to the rows. Derive seat labels and camera placement from that dataset. Keep the selected seat in the cabin dialog so changes to the map and camera use the same selection.

Use the existing Cesium dependency for a separate cabin scene that loads when the preview opens. Release its rendering resources when the user leaves the preview. A cabin camera inside the live aircraft scene would couple the example to aircraft tracking, camera restoration, and different aircraft models. Keep live position, weather, and Follow controls out of the cabin scene.

## How we will verify it

- Playwright opens the example cabin from a selected aircraft in Demo. On desktop and a touch phone viewport, it selects a left window seat, a right window seat, and an aisle seat. It checks the seat label and confirms the rendered viewpoint and window direction change with the seat.
- Playwright checks keyboard controls, reduced motion, the return to the highlighted seat, and focus restoration after closing. A blocked 3D preview leaves the map and seat labels available.
- The existing tracker verification suite checks the Pages build and the established aircraft flows. Capture the seat map and a window preview at both screen sizes for review.
