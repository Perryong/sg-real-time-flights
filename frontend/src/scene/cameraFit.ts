import { BoundingSphere, Cartesian3, Ellipsoid, Matrix4, Transforms, type PerspectiveFrustum } from "cesium";

export interface MapViewport {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function fitAxis(positions: Cartesian3[], axis: "x" | "y", first: number, last: number, tangent: number) {
  const padding = (last - first) * 0.08;
  const low = (2 * (first + padding) - 1) * tangent;
  const high = (2 * (last - padding) - 1) * tangent;
  let minimum = Infinity, maximum = -Infinity;
  for (const point of positions) {
    // At camera distance d, the two projected edges shift by d times their ray slopes.
    minimum = Math.min(minimum, point[axis] + point.z * low);
    maximum = Math.max(maximum, point[axis] + point.z * high);
  }
  return {
    distance: (maximum - minimum) / (high - low),
    center: (d: number) => (maximum + minimum - d * (low + high)) / 2,
  };
}

export function fitMapCamera(positions: Cartesian3[], viewport: MapViewport, frustum: PerspectiveFrustum) {
  const { fovy, aspectRatio } = frustum;
  if (!positions.length || !fovy || !aspectRatio) return undefined;
  const center = Ellipsoid.WGS84.scaleToGeodeticSurface(BoundingSphere.fromPoints(positions).center)
    ?? Ellipsoid.WGS84.scaleToGeodeticSurface(positions[0])!;
  const localToWorld = Transforms.eastNorthUpToFixedFrame(center);
  const worldToLocal = Matrix4.inverseTransformation(localToWorld, new Matrix4());
  const localPositions = positions.map(position => Matrix4.multiplyByPoint(worldToLocal, position, new Cartesian3()));
  const verticalTangent = Math.tan(fovy / 2);
  const horizontal = fitAxis(localPositions, "x", viewport.left, viewport.right, verticalTangent * aspectRatio);
  const vertical = fitAxis(localPositions, "y", 1 - viewport.bottom, 1 - viewport.top, verticalTangent);
  const distance = localPositions.reduce((distance, point) => Math.max(distance, point.z + 16000),
    Math.max(horizontal.distance, vertical.distance));
  const localCamera = new Cartesian3(horizontal.center(distance), vertical.center(distance), distance);
  const destination = Matrix4.multiplyByPoint(localToWorld, localCamera, new Cartesian3());
  const destinationFrame = Transforms.eastNorthUpToFixedFrame(destination);
  const localToDestination = Matrix4.multiplyTransformation(
    Matrix4.inverseTransformation(destinationFrame, new Matrix4()), localToWorld, new Matrix4(),
  );
  // flyTo discards the bearing of a near-vertical direction. Give it explicit camera angles
  // relative to east, north and up at the destination.
  const down = Matrix4.multiplyByPointAsVector(localToDestination, new Cartesian3(0, 0, -1), new Cartesian3());
  const north = Matrix4.multiplyByPointAsVector(localToDestination, Cartesian3.UNIT_Y, new Cartesian3());
  const east = Matrix4.multiplyByPointAsVector(localToDestination, Cartesian3.UNIT_X, new Cartesian3());
  const horizontalDirection = Math.hypot(down.x, down.y);
  const orientation = horizontalDirection < 1e-12
    ? { heading: Math.atan2(north.x, north.y), pitch: -Math.PI / 2, roll: 0 }
    : {
      heading: Math.atan2(down.x, down.y),
      pitch: Math.atan2(down.z, horizontalDirection),
      roll: Math.atan2(-east.z, north.z),
    };
  return { destination, orientation };
}
