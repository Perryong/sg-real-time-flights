import {
  Appearance,
  BoundingSphere,
  ComponentDatatype,
  Geometry,
  GeometryAttribute,
  GeometryAttributes,
  GeometryInstance,
  Primitive,
  PrimitiveType,
  type Scene,
} from "cesium";
import { cabin, cabinRows, type CabinPoint, type CabinSeat } from "./layout";

type RGB = readonly [number, number, number];

const vertex = `
  in vec3 position3DHigh;
  in vec3 position3DLow;
  in vec3 color;
  in float batchId;
  out vec3 tint;
  out vec3 cabinPosition;
  void main() {
    tint = color;
    cabinPosition = position3DHigh + position3DLow;
    gl_Position = czm_modelViewProjectionRelativeToEye * czm_computePosition();
  }
`;

const paint = `
  in vec3 tint;
  void main() { out_FragColor = vec4(tint, 1.0); }
`;

const skyPaint = `
  in vec3 cabinPosition;

  float grain(vec2 point) {
    return fract(sin(dot(point, vec2(127.1, 311.7))) * 43758.5453);
  }

  float noise(vec2 point) {
    vec2 cell = floor(point);
    vec2 u = fract(point);
    u = u * u * (3.0 - 2.0 * u);
    return mix(mix(grain(cell), grain(cell + vec2(1, 0)), u.x),
               mix(grain(cell + vec2(0, 1)), grain(cell + vec2(1, 1)), u.x), u.y);
  }

  void main() {
    vec3 ray = normalize(cabinPosition);
    float elevation = ray.z;
    vec3 horizon = vec3(0.78, 0.88, 0.97);
    vec3 sky = mix(horizon, vec3(0.31, 0.60, 0.86), smoothstep(-0.035, 0.44, elevation));
    sky = mix(sky, vec3(0.48, 0.65, 0.82), smoothstep(0.01, 0.55, -elevation));
    vec2 cloudPoint = ray.xy * 1.8 / max(0.027, -elevation) + vec2(3.1, 9.7);
    float mass = noise(cloudPoint) * 0.53 + noise(cloudPoint * 2.1) * 0.27
      + noise(cloudPoint * 4.3) * 0.13 + noise(cloudPoint * 8.5) * 0.07;
    float clouds = smoothstep(0.39, 0.61, mass) * smoothstep(0.025, 0.14, -elevation);
    vec3 cloudLight = mix(vec3(0.65, 0.75, 0.88), vec3(0.98, 0.98, 0.97), smoothstep(0.37, 0.65, mass));
    out_FragColor = vec4(mix(sky, cloudLight, clouds), 1.0);
  }
`;

class CabinMesh {
  private positions: number[] = [];
  private colors: number[] = [];

  triangle(a: CabinPoint, b: CabinPoint, c: CabinPoint, color: RGB) {
    this.positions.push(...a, ...b, ...c);
    this.colors.push(...color, ...color, ...color);
  }

  quad(a: CabinPoint, b: CabinPoint, c: CabinPoint, d: CabinPoint, color: RGB) {
    this.triangle(a, b, c, color);
    this.triangle(a, c, d, color);
  }

  box(x: number, y: number, z: number, width: number, length: number, height: number, color: RGB) {
    const x1 = x - width / 2, x2 = x + width / 2;
    const y1 = y - length / 2, y2 = y + length / 2;
    const z1 = z - height / 2, z2 = z + height / 2;
    this.quad([x1, y1, z2], [x2, y1, z2], [x2, y2, z2], [x1, y2, z2], color);
    this.quad([x1, y1, z1], [x2, y1, z1], [x2, y2, z1], [x1, y2, z1], shade(color, 0.68));
    this.quad([x1, y1, z1], [x2, y1, z1], [x2, y1, z2], [x1, y1, z2], shade(color, 0.89));
    this.quad([x1, y2, z1], [x2, y2, z1], [x2, y2, z2], [x1, y2, z2], shade(color, 0.94));
    this.quad([x1, y1, z1], [x1, y2, z1], [x1, y2, z2], [x1, y1, z2], shade(color, 0.78));
    this.quad([x2, y1, z1], [x2, y2, z1], [x2, y2, z2], [x2, y1, z2], shade(color, 0.83));
  }

  bridge(from: CabinPoint[], to: CabinPoint[], color: RGB, directional = false) {
    from.forEach((point, index) => {
      const next = (index + 1) % from.length;
      const edgeLight = directional ? 0.92 + Math.sin(index * 2 * Math.PI / from.length) * 0.08 : 1;
      this.quad(point, from[next], to[next], to[index], shade(color, edgeLight));
    });
  }

  cap(points: CabinPoint[], color: RGB) {
    for (let index = 1; index < points.length - 1; index++) {
      this.triangle(points[0], points[index], points[index + 1], color);
    }
  }

  mount(scene: Scene, fragmentShaderSource = paint) {
    const positions = new Float64Array(this.positions);
    const attributes = Object.assign(new GeometryAttributes(), {
      position: new GeometryAttribute({
        componentDatatype: ComponentDatatype.DOUBLE,
        componentsPerAttribute: 3,
        values: positions,
      }),
      color: new GeometryAttribute({
        componentDatatype: ComponentDatatype.FLOAT,
        componentsPerAttribute: 3,
        values: new Float32Array(this.colors),
      }),
    });
    const geometry = new Geometry({
      attributes,
      primitiveType: PrimitiveType.TRIANGLES,
      boundingSphere: BoundingSphere.fromVertices(positions),
    });
    scene.primitives.add(new Primitive({
      geometryInstances: new GeometryInstance({ geometry }),
      appearance: new Appearance({
        vertexShaderSource: vertex,
        fragmentShaderSource,
        translucent: false,
        renderState: { depthTest: { enabled: true }, depthMask: true },
      }),
      asynchronous: false,
      allowPicking: false,
    }));
  }
}

const shade = ([red, green, blue]: RGB, light: number): RGB => [
  Math.min(1, red * light), Math.min(1, green * light), Math.min(1, blue * light),
];

const wall: RGB = [0.75, 0.74, 0.70];
const shell: RGB = [0.24, 0.34, 0.39];
const upholstery: RGB = [0.20, 0.38, 0.43];

const nose = cabinRows[0].windows[0].center[1] + cabin.rowPitch / 2;
const tail = cabinRows.at(-1)!.windows[0].center[1] - cabin.rowPitch / 2;
const planeLength = nose - tail;

function longitudinalPanel(mesh: CabinMesh, x1: number, z1: number, x2: number, z2: number, color: RGB) {
  mesh.quad([x1, tail, z1], [x2, tail, z2], [x2, nose, z2], [x1, nose, z1], color);
}

function shapeCabin(mesh: CabinMesh) {
  const section = [
    { x: cabin.sideWall, z: 0.0, tint: shade(wall, 0.62) },
    { x: cabin.sideWall, z: 0.82, tint: shade(wall, 0.77) },
    { x: cabin.sideWall, z: 2.25, tint: shade(wall, 0.89) },
    { x: 1.65, z: 2.43, tint: shade(wall, 0.99) },
    { x: 1.22, z: 2.54, tint: shade(wall, 1.12) },
    { x: 0.72, z: 2.56, tint: shade(wall, 1.04) },
    { x: 0, z: 2.56, tint: wall },
  ];
  const windowBayBottom = 0.82;
  const windowBayTop = 1.78;

  for (const side of [-1, 1]) {
    for (let i = 1; i < section.length; i++) {
      const a = section[i - 1], b = section[i];
      if (a.z === windowBayBottom) {
        longitudinalPanel(mesh, side * a.x, windowBayTop, side * b.x, b.z, b.tint);
      } else {
        longitudinalPanel(mesh, side * a.x, a.z, side * b.x, b.z, b.tint);
      }
    }

    for (const row of cabinRows) {
      const window = row.windows[side === -1 ? 0 : 1];
      const [x, y, z] = window.center;
      windowCutout(mesh, x, y, z, windowBayBottom, windowBayTop, side);
      mesh.box(side * 1.30, row.y + 0.16, 2.18, 0.96, 0.78, 0.23, [0.72, 0.73, 0.69]);
      longitudinalBinFace(mesh, side, row.y + 0.16);
      mesh.box(side * 0.88, row.y + 0.16, 2.107, 0.17, 0.29, 0.025, [0.51, 0.55, 0.53]);
      mesh.box(side * 0.39, row.y + 0.16, 2.524, 0.04, 0.775, 0.018, [0.88, 0.94, 0.94]);
      mesh.box(side * 0.305, row.y + 0.16, 0.006, 0.018, 0.79, 0.008, [0.43, 0.55, 0.54]);
    }
  }

  mesh.box(0, (nose + tail) / 2, -0.026, 3.77, planeLength, 0.055, [0.23, 0.30, 0.30]);
  mesh.box(0, (nose + tail) / 2, 0.003, 0.60, planeLength, 0.007, [0.29, 0.36, 0.36]);
  for (const end of [nose, tail]) {
    mesh.box(0, end, 1.26, 3.72, 0.04, 2.51, shade(wall, 0.87));
    const face = end === nose ? end - 0.032 : end + 0.032;
    mesh.box(0, face, 1.03, 0.61, 0.035, 1.99, [0.51, 0.54, 0.50]);
    mesh.box(0.13, face, 1.05, 0.09, 0.055, 0.027, [0.27, 0.34, 0.35]);
    mesh.box(0, face, 2.22, 0.24, 0.045, 0.076, [0.67, 0.79, 0.60]);
  }
}

function longitudinalBinFace(mesh: CabinMesh, side: number, y: number) {
  mesh.quad(
    [side * 0.82, y - 0.39, 2.08], [side * 0.73, y - 0.39, 2.24],
    [side * 0.73, y + 0.39, 2.24], [side * 0.82, y + 0.39, 2.08],
    [0.77, 0.77, 0.73],
  );
}

function windowCutout(mesh: CabinMesh, x: number, y: number, z: number, bottom: number, top: number, side: number) {
  const halfBayWidth = cabin.rowPitch / 2;
  const corners = [bottom, top].flatMap((height) => [-halfBayWidth, halfBayWidth].map(
    (edge) => Math.atan2(height - z, edge),
  ));
  const angles = corners.concat(Array.from({ length: 28 }, (_, i) => -Math.PI + i * 2 * Math.PI / 28)).sort((a, b) => a - b);
  const panel = angles.map((angle): CabinPoint => {
    const dy = Math.cos(angle), dz = Math.sin(angle);
    const distance = Math.min(halfBayWidth / Math.abs(dy), (dz > 0 ? top - z : z - bottom) / Math.abs(dz));
    return [x, y + dy * distance, z + dz * distance];
  });
  const rounding = (value: number) => Math.sign(value) * Math.abs(value) ** 0.63;
  const rim = (depth: number, width: number, height: number) => angles.map((angle): CabinPoint => [
    x + side * depth, y + rounding(Math.cos(angle)) * width / 2, z + rounding(Math.sin(angle)) * height / 2,
  ]);
  const outer = rim(-0.006, cabin.windowWidth + 0.145, cabin.windowHeight + 0.155);
  const inner = rim(-0.035, cabin.windowWidth + 0.077, cabin.windowHeight + 0.078);
  const glassEdge = rim(0.070, cabin.windowWidth, cabin.windowHeight);
  const seal = rim(0.082, cabin.windowWidth - 0.018, cabin.windowHeight - 0.022);

  mesh.bridge(panel, outer, wall);
  mesh.bridge(outer, inner, [0.93, 0.91, 0.86], true);
  mesh.bridge(inner, glassEdge, [0.78, 0.80, 0.77], true);
  mesh.bridge(glassEdge, seal, [0.34, 0.41, 0.41]);
}

function roundedBack(cx: number, y: number, bottom: number, top: number, width: number, edge: number): CabinPoint[] {
  const left = cx - width / 2, right = cx + width / 2;
  return [
    [left + edge, y, bottom], [right - edge, y, bottom],
    [right, y, bottom + edge], [right, y, top - edge],
    [right - edge, y, top], [left + edge, y, top],
    [left, y, top - edge], [left, y, bottom + edge],
  ];
}

function seatBack(mesh: CabinMesh, x: number, y: number, bottom: number, top: number, width: number, color: RGB) {
  const front = roundedBack(x, y + 0.036, bottom, top, width, 0.045);
  const bevel = roundedBack(x, y - 0.018, bottom, top, width, 0.045);
  const back = roundedBack(x, y - 0.044, bottom + 0.018, top - 0.018, width - 0.034, 0.039);
  mesh.bridge(front, bevel, shade(color, 0.91), true);
  mesh.bridge(bevel, back, shade(color, 1.15), true);
  mesh.cap(back, color);
  mesh.cap(front, color);
}

function modelSeat(mesh: CabinMesh, seat: CabinSeat) {
  const [x, y] = seat.eye;
  seatBack(mesh, x, y - 0.19, 0.41, 1.23, 0.458, shell);
  seatBack(mesh, x, y - 0.13, 0.48, 1.22, 0.423, upholstery);
  seatBack(mesh, x, y - 0.085, 1.06, 1.23, 0.32, [0.48, 0.63, 0.62]);
  mesh.box(x, y + 0.008, 0.48, 0.43, 0.49, 0.115, upholstery);
  mesh.cap(roundedBack(x, y - 0.235, 0.935, 1.169, 0.32, 0.057), [0.28, 0.40, 0.45]);
  mesh.box(x, y - 0.24, 0.988, 0.18, 0.008, 0.008, [0.42, 0.54, 0.57]);
  mesh.box(x, y - 0.239, 0.738, 0.327, 0.04, 0.248, [0.44, 0.50, 0.51]);
  mesh.box(x, y - 0.263, 0.868, 0.076, 0.024, 0.025, [0.60, 0.68, 0.68]);
  mesh.box(x, y - 0.255, 0.49, 0.33, 0.04, 0.13, [0.22, 0.28, 0.29]);
  mesh.box(x, y - 0.259, 0.555, 0.31, 0.033, 0.018, [0.38, 0.44, 0.45]);
  for (const side of [-1, 1]) {
    mesh.box(x + side * 0.22, y + 0.019, 0.685, 0.046, 0.40, 0.051, [0.44, 0.52, 0.53]);
    mesh.box(x + side * 0.18, y - 0.025, 0.23, 0.037, 0.35, 0.41, [0.35, 0.39, 0.38]);
  }
}

type WingStation = { leading: CabinPoint; trailing: CabinPoint };

function pointAcrossWing({ leading, trailing }: WingStation, fraction: number): CabinPoint {
  return [
    leading[0],
    leading[1] + (trailing[1] - leading[1]) * fraction,
    leading[2] + (trailing[2] - leading[2]) * fraction,
  ];
}

function modelWings(mesh: CabinMesh) {
  const leading = cabinRows[cabin.wing.firstRow - 1].y + 0.6;
  const trailing = cabinRows[cabin.wing.lastRow - 1].y - 0.55;
  const panels: { fraction: number; color: RGB }[] = [
    { fraction: 0.08, color: [0.72, 0.79, 0.83] },
    { fraction: 0.11, color: [0.76, 0.82, 0.85] },
    { fraction: 0.71, color: [0.84, 0.88, 0.90] },
    { fraction: 0.725, color: [0.56, 0.65, 0.70] },
    { fraction: 1, color: [0.76, 0.82, 0.85] },
  ];

  for (const side of [-1, 1]) {
    const stations: WingStation[] = [
      { leading: [side * 1.72, leading, -0.02], trailing: [side * 1.72, trailing, -0.26] },
      { leading: [side * 7.2, leading - 3.1, 0.14], trailing: [side * 7.2, trailing - 2.17, -0.03] },
      { leading: [side * 17.1, leading - 7.25, 0.57], trailing: [side * 17.1, leading - 8.56, 0.49] },
    ];
    for (let i = 1; i < stations.length; i++) {
      const from = stations[i - 1], to = stations[i];
      let edge = 0;
      for (const { fraction, color } of panels) {
        mesh.quad(pointAcrossWing(from, edge), pointAcrossWing(to, edge),
          pointAcrossWing(to, fraction), pointAcrossWing(from, fraction), color);
        edge = fraction;
      }
    }

    const contour = stations.map((station) => station.leading).concat([...stations].reverse().map((station) => station.trailing));
    mesh.bridge(contour, contour.map(([x, y, z]) => [x, y, z - 0.14]), [0.56, 0.65, 0.71]);
    const tip = stations[2];
    mesh.quad(tip.leading, tip.trailing, [side * 17.42, leading - 8.61, 1.65],
      [side * 17.45, leading - 8.12, 1.75], [0.32, 0.53, 0.49]);
  }
}

export function addCabinMeshes(scene: Scene) {
  const interior = new CabinMesh();
  shapeCabin(interior);
  cabinRows.forEach(({ seats }) => seats.forEach((seat) => modelSeat(interior, seat)));
  interior.mount(scene);

  const wings = new CabinMesh();
  modelWings(wings);
  wings.mount(scene);

  const sky = new CabinMesh();
  sky.box(0, 0, 0, 1000, 1000, 1000, [1, 1, 1]);
  sky.mount(scene, skyPaint);
}
