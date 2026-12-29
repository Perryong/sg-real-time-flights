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
import type { CabinLayout, CabinPoint, CabinSeat } from "./layout";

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

function longitudinalPanel(
  mesh: CabinMesh, front: number, rear: number, x1: number, z1: number, x2: number, z2: number, color: RGB,
) {
  mesh.quad([x1, rear, z1], [x2, rear, z2], [x2, front, z2], [x1, front, z1], color);
}

function shapeCabin(mesh: CabinMesh, layout: CabinLayout) {
  const { frontY, rearY, halfWidth } = layout.bounds;
  const section = [
    { x: 1, z: 0, tint: shade(wall, 0.62) },
    { x: 1, z: 0.82, tint: shade(wall, 0.77) },
    { x: 1, z: 2.25, tint: shade(wall, 0.89) },
    { x: 0.88, z: 2.43, tint: shade(wall, 0.99) },
    { x: 0.65, z: 2.54, tint: shade(wall, 1.12) },
    { x: 0.39, z: 2.56, tint: shade(wall, 1.04) },
    { x: 0, z: 2.56, tint: wall },
  ];
  const windowBayBottom = 0.82;
  const windowBayTop = 1.78;
  const wallPanel = (front: number, rear: number, x: number) => longitudinalPanel(
    mesh, front, rear, x, windowBayBottom, x, windowBayTop, wall,
  );

  for (const side of [-1, 1]) {
    for (let i = 1; i < section.length; i++) {
      const a = section[i - 1], b = section[i];
      const bottom = a.z === windowBayBottom ? windowBayTop : a.z;
      longitudinalPanel(mesh, frontY, rearY, side * a.x * halfWidth, bottom, side * b.x * halfWidth, b.z, b.tint);
    }

    let panelFront = frontY;
    for (const row of layout.rows) {
      const window = row.windows.find((option) => option.side === (side < 0 ? "left" : "right"));
      if (!window) continue;
      const [x, y, z] = window.center;
      const halfBayWidth = Math.min(0.31, row.pitchM / 2);
      wallPanel(panelFront, y + halfBayWidth, x);
      windowCutout(mesh, x, y, z, windowBayBottom, windowBayTop, side, halfBayWidth, layout);
      panelFront = y - halfBayWidth;
    }
    wallPanel(panelFront, rearY, side * halfWidth);

    for (const row of layout.rows) {
      const length = Math.min(0.96, row.pitchM) - 0.02;
      const binX = side * halfWidth * 0.70;
      mesh.box(binX, row.y, 2.18, halfWidth * 0.52, length, 0.23, [0.72, 0.73, 0.69]);
      longitudinalPanel(mesh, row.y + length / 2, row.y - length / 2,
        side * halfWidth * 0.44, 2.08, side * halfWidth * 0.39, 2.24, [0.77, 0.77, 0.73]);
      mesh.box(side * halfWidth * 0.47, row.y, 2.055, 0.17, 0.29, 0.025, [0.51, 0.55, 0.53]);
    }
  }

  mesh.box(0, (frontY + rearY) / 2, -0.026, 2 * halfWidth, frontY - rearY, 0.055, [0.23, 0.30, 0.30]);
  for (const row of layout.rows) {
    for (const aisle of row.aisles) {
      const length = row.pitchM + row.gapBeforeM;
      const center = row.y + row.gapBeforeM / 2;
      mesh.box(aisle.x, center, 0.005, aisle.width, length, 0.007, [0.29, 0.36, 0.36]);
      mesh.box(aisle.x, row.y, 2.524, 0.05, row.pitchM - 0.015, 0.023, [0.85, 0.91, 0.92]);
      for (const side of [-1, 1]) {
        mesh.box(aisle.x + side * aisle.width / 2, center, 0.009, 0.015, length, 0.008, [0.43, 0.55, 0.54]);
      }
    }
    if (row.featuresBefore.length > 0 && row.gapBeforeM >= 0.35) {
      const at = row.y + (row.pitchM + row.gapBeforeM) / 2;
      for (const side of [-1, 1]) {
        mesh.box(side * (halfWidth - 0.025), at, 1.22, 0.05, row.gapBeforeM - 0.04, 2.33, [0.61, 0.63, 0.61]);
      }
    }
  }
  for (const end of [frontY, rearY]) {
    mesh.box(0, end, 1.26, 2 * halfWidth, 0.04, 2.51, shade(wall, 0.87));
    const face = end === frontY ? end - 0.032 : end + 0.032;
    mesh.box(0, face, 1.03, 0.61, 0.035, 1.99, [0.51, 0.54, 0.50]);
    mesh.box(0.13, face, 1.05, 0.09, 0.055, 0.027, [0.27, 0.34, 0.35]);
    mesh.box(0, face, 2.22, 0.24, 0.045, 0.076, [0.67, 0.79, 0.60]);
  }
}

function windowCutout(
  mesh: CabinMesh, x: number, y: number, z: number, bottom: number, top: number, side: number,
  halfBayWidth: number, { windowWidth, windowHeight }: CabinLayout,
) {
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
  const outer = rim(-0.006, Math.min(windowWidth + 0.145, 2 * halfBayWidth - 0.03), windowHeight + 0.155);
  const inner = rim(-0.035, Math.min(windowWidth + 0.077, 2 * halfBayWidth - 0.07), windowHeight + 0.078);
  const glassEdge = rim(0.070, Math.min(windowWidth, 2 * halfBayWidth - 0.11), windowHeight);
  const seal = rim(0.082, Math.min(windowWidth, 2 * halfBayWidth - 0.11) - 0.018, windowHeight - 0.022);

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
  const direction = seat.rearFacing ? -1 : 1;
  const upholsteryWidth = Math.min(seat.widthM, seat.slotWidthM);
  const shellWidth = upholsteryWidth + 0.035;
  const premium = seat.cabinClass === "Business" || seat.cabinClass === "First";
  const top = premium ? 1.29 : 1.23;
  seatBack(mesh, x, y - direction * 0.19, 0.41, top, shellWidth, shell);
  seatBack(mesh, x, y - direction * 0.13, 0.48, top - 0.01, upholsteryWidth, upholstery);
  seatBack(mesh, x, y - direction * 0.085, top - 0.17, top, 0.32, [0.48, 0.63, 0.62]);
  mesh.box(x, y + direction * (premium ? 0.12 : 0.008), 0.48, upholsteryWidth, premium ? 0.71 : 0.49, 0.115, upholstery);
  mesh.cap(roundedBack(x, y - direction * 0.235, 0.935, 1.169, 0.32, 0.057), [0.28, 0.40, 0.45]);
  mesh.box(x, y - direction * 0.24, 0.988, 0.18, 0.008, 0.008, [0.42, 0.54, 0.57]);
  mesh.box(x, y - direction * 0.239, 0.738, 0.327, 0.04, 0.248, [0.44, 0.50, 0.51]);
  mesh.box(x, y - direction * 0.263, 0.868, 0.076, 0.024, 0.025, [0.60, 0.68, 0.68]);
  mesh.box(x, y - direction * 0.255, 0.49, 0.33, 0.04, 0.13, [0.22, 0.28, 0.29]);
  mesh.box(x, y - direction * 0.259, 0.555, 0.31, 0.033, 0.018, [0.38, 0.44, 0.45]);
  for (const side of [-1, 1]) {
    mesh.box(x + side * upholsteryWidth / 2, y + direction * 0.019, 0.685,
      0.046, premium ? 0.62 : 0.40, premium ? 0.31 : 0.051, [0.44, 0.52, 0.53]);
    mesh.box(x + side * upholsteryWidth * 0.42, y - direction * 0.025, 0.23, 0.037, 0.35, 0.41, [0.35, 0.39, 0.38]);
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

function modelWings(mesh: CabinMesh, layout: CabinLayout) {
  const { leadingY, trailingY, halfSpan, sweepDeg } = layout.wing;
  const widebody = layout.aircraftType !== undefined && layout.aircraftType !== "A320";
  const airbusCurve = layout.aircraftType === "A359" || layout.aircraftType === "A35K";
  const rakedTip = layout.aircraftType === "B77L" || layout.aircraftType === "B77W";
  const { halfWidth } = layout.bounds;
  const root = halfWidth - 0.15;
  const sweep = Math.tan(sweepDeg * Math.PI / 180);
  const chord = leadingY - trailingY;
  const panels: { fraction: number; color: RGB }[] = [
    { fraction: 0.08, color: [0.72, 0.79, 0.83] },
    { fraction: 0.11, color: [0.76, 0.82, 0.85] },
    { fraction: 0.71, color: [0.84, 0.88, 0.90] },
    { fraction: 0.725, color: [0.56, 0.65, 0.70] },
    { fraction: 1, color: [0.76, 0.82, 0.85] },
  ];

  for (const side of [-1, 1]) {
    const kink = root + (halfSpan - root) * 0.35;
    const delta = (x: number) => (x - root) * sweep;
    const tipY = leadingY - delta(halfSpan);
    const stations: WingStation[] = [
      { leading: [side * root, leadingY, -0.02], trailing: [side * root, trailingY, -0.26] },
      {
        leading: [side * kink, leadingY - delta(kink), 0.14],
        trailing: [side * kink, trailingY - delta(kink) + 0.16 * chord, -0.03],
      },
      {
        leading: [side * halfSpan, tipY - (rakedTip ? 0.85 : 0), airbusCurve ? 1.38 : 0.60],
        trailing: [side * halfSpan, tipY - (rakedTip ? 0.85 : 0) - chord * 0.22, airbusCurve ? 1.24 : 0.49],
      },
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
    if (!rakedTip) {
      const tip = stations[2];
      const accent: RGB = airbusCurve ? [0.76, 0.81, 0.84] : [0.32, 0.53, 0.49];
      mesh.quad(tip.leading, tip.trailing, [side * halfSpan, tipY - chord * 0.19, airbusCurve ? 2.38 : 1.46],
        [side * halfSpan, tipY - chord * 0.10, airbusCurve ? 2.64 : 1.57], accent);
    }
    modelEngine(mesh, side * (root + (halfSpan - root) * 0.25), leadingY - delta(kink) + 1.4, widebody);
  }
}

function modelEngine(mesh: CabinMesh, x: number, y: number, widebody: boolean) {
  const radius = widebody ? 1.54 : 0.88;
  const z = -radius - 0.42;
  const length = widebody ? 4.7 : 2.46;
  const ring = (at: number, size: number) => Array.from({ length: 28 }, (_, index): CabinPoint => {
    const angle = index * Math.PI / 14;
    return [x + Math.cos(angle) * size, at, z + Math.sin(angle) * size];
  });
  const intake = ring(y, radius * 0.9);
  const barrel = ring(y - length * 0.22, radius);
  const exhaust = ring(y - length, radius * 0.72);
  const aperture = ring(y + 0.01, radius * 0.73);
  mesh.bridge(intake, barrel, [0.74, 0.79, 0.82], true);
  mesh.bridge(barrel, exhaust, [0.70, 0.74, 0.78], true);
  mesh.bridge(intake, aperture, [0.64, 0.69, 0.73], true);
  mesh.cap(aperture, [0.26, 0.30, 0.34]);
  mesh.cap(exhaust, [0.30, 0.34, 0.38]);
}

export function addCabinMeshes(scene: Scene, layout: CabinLayout) {
  const interior = new CabinMesh();
  shapeCabin(interior, layout);
  layout.rows.forEach(({ seats }) => seats.forEach((seat) => modelSeat(interior, seat)));
  interior.mount(scene);

  const wings = new CabinMesh();
  modelWings(wings, layout);
  wings.mount(scene);

  const sky = new CabinMesh();
  sky.box(0, 0, 0, 1000, 1000, 1000, [1, 1, 1]);
  sky.mount(scene, skyPaint);
}
