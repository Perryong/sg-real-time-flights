import {
  Cartesian3, Color, HeightReference, PolylineDashMaterialProperty, type EntityCollection, type PerspectiveFrustum,
} from "cesium";
import { journeySegmentBreak, type JourneyPoint } from "../journey/types";
import { fitMapCamera, type MapViewport } from "./cameraFit";

const measured = Color.fromCssColorString("#c3ed90");
const estimated = Color.fromCssColorString("#eac277");
const unknownAltitude = Color.fromCssColorString("#9ab5c1");
const markerId = "selected-journey-observation";

export function fitJourneyCamera(points: JourneyPoint[], viewport: MapViewport, frustum: PerspectiveFrustum) {
  return fitMapCamera(points.map(journeyPosition), viewport, frustum);
}

export function journeyPosition(point: JourneyPoint) {
  return Cartesian3.fromDegrees(point.lon, point.lat, (point.altitude_ft ?? 0) * 0.3048);
}

function marker(point: JourneyPoint, selected: boolean) {
  const unknown = point.altitude_ft === null;
  const color = point.estimated ? estimated : unknown ? unknownAltitude : measured;
  return {
    pixelSize: selected ? 15 : 7,
    color: unknown ? Color.TRANSPARENT : color,
    outlineColor: selected ? Color.WHITE : unknown ? color : Color.BLACK,
    outlineWidth: selected ? 3 : 2,
    heightReference: unknown ? HeightReference.CLAMP_TO_GROUND : HeightReference.NONE,
  };
}

export function drawJourney(entities: EntityCollection, points: JourneyPoint[]) {
  entities.suspendEvents();
  try {
    entities.removeAll();
    const paths: { projected: boolean; positions: Cartesian3[] }[] = [];
    let path: (typeof paths)[number] | undefined;
    for (let i = 0; i < points.length; i++) {
      const point = points[i];
      const next = points[i + 1];
      const connected = next && !journeySegmentBreak(point, next);
      if ((!path && !connected) || point.altitude_ft === null) {
        entities.add({ position: journeyPosition(point), point: marker(point, false) });
      }
      if (!connected) {
        path = undefined;
        continue;
      }
      const projected = point.altitude_ft === null || next.altitude_ft === null;
      if (!path || path.projected !== projected) {
        path = { projected, positions: [journeyPosition(point)] };
        paths.push(path);
      }
      path.positions.push(journeyPosition(next));
    }
    for (const { projected, positions } of paths) {
      entities.add({
        polyline: {
          positions,
          clampToGround: projected,
          width: projected ? 3 : 4,
          material: projected ? new PolylineDashMaterialProperty({ color: unknownAltitude, dashLength: 12 }) : measured,
        },
      });
    }
  } finally {
    entities.resumeEvents();
  }
}

export function markJourneyPoint(entities: EntityCollection, point: JourneyPoint | undefined) {
  entities.removeById(markerId);
  if (point) entities.add({ id: markerId, position: journeyPosition(point), point: marker(point, true) });
}
