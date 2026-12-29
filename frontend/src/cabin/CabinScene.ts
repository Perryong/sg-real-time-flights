import { Cartesian3, CesiumWidget, Color, type PerspectiveFrustum } from "cesium";
import { addCabinMeshes } from "./CabinMeshes";
import type { CabinLayout, CabinSeat } from "./layout";

export type CabinScene = {
  moveTo: (seat: CabinSeat) => void;
  turn: (yaw: number, pitch: number) => void;
  lookToWindow: () => void;
  reset: () => void;
  destroy: () => void;
};

type SceneEvents = { onReady: () => void; onError: () => void };
const radians = Math.PI / 180;

export function createCabinScene(host: HTMLElement, layout: CabinLayout, firstSeat: CabinSeat, { onReady, onError }: SceneEvents): CabinScene {
  const widget = new CesiumWidget(host, {
    baseLayer: false,
    globe: false,
    skyAtmosphere: false,
    skyBox: false,
    scene3DOnly: true,
    orderIndependentTranslucency: false,
    showRenderLoopErrors: false,
    automaticallyTrackDataSourceClocks: false,
    blurActiveElementOnCanvasFocus: false,
    creditContainer: document.createElement("div"),
    requestRenderMode: true,
    maximumRenderTimeChange: Number.POSITIVE_INFINITY,
    msaaSamples: 4,
  });

  const { scene, camera, canvas } = widget;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const up = Cartesian3.UNIT_Z;
  let seat = firstSeat;
  let yaw = 0;
  let pitch = 0;
  let animation = 0;
  let disposed = false;
  const reportError = () => queueMicrotask(() => { if (!disposed) onError(); });
  const contextLost = (event: Event) => { event.preventDefault(); reportError(); };
  const removeError = scene.renderError.addEventListener(reportError);
  const removeReady = scene.postRender.addEventListener(() => {
    removeReady();
    onReady();
  });
  canvas.tabIndex = -1;
  canvas.addEventListener("webglcontextlost", contextLost);

  function destroy() {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(animation);
    canvas.removeEventListener("webglcontextlost", contextLost);
    removeError();
    removeReady();
    widget.screenSpaceEventHandler.destroy();
    widget.destroy();
  }

  function aim(nextYaw: number, nextPitch: number) {
    yaw = Math.atan2(Math.sin(nextYaw), Math.cos(nextYaw));
    pitch = Math.min(72 * radians, Math.max(-72 * radians, nextPitch));
    const horizontal = Math.cos(pitch);
    Cartesian3.fromElements(Math.sin(yaw) * horizontal, Math.cos(yaw) * horizontal, Math.sin(pitch), camera.direction);
    Cartesian3.normalize(Cartesian3.cross(camera.direction, up, camera.right), camera.right);
    Cartesian3.cross(camera.right, camera.direction, camera.up);
    scene.requestRender();
  }

  function moveTo(next: CabinSeat) {
    cancelAnimationFrame(animation);
    seat = next;
    Cartesian3.fromElements(...seat.eye, camera.position);
    aim(seat.rearFacing ? Math.PI : 0, 0);
  }

  function animateAim(nextYaw: number, nextPitch: number) {
    cancelAnimationFrame(animation);
    if (reducedMotion.matches) {
      aim(nextYaw, nextPitch);
      return;
    }
    const originalYaw = yaw, originalPitch = pitch;
    const headingChange = Math.atan2(Math.sin(nextYaw - yaw), Math.cos(nextYaw - yaw));
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 230);
      const progress = 1 - (1 - t) ** 3;
      aim(originalYaw + headingChange * progress, originalPitch + (nextPitch - originalPitch) * progress);
      if (t < 1) animation = requestAnimationFrame(tick);
    };
    animation = requestAnimationFrame(tick);
  }

  try {
    scene.screenSpaceCameraController.enableInputs = false;
    scene.fog.enabled = false;
    scene.highDynamicRange = false;
    scene.backgroundColor = Color.fromCssColorString("#b4cbe2");
    const frustum = camera.frustum as PerspectiveFrustum;
    frustum.fov = 100 * radians;
    frustum.near = 0.035;
    frustum.far = 1100;
    addCabinMeshes(scene, layout);
    moveTo(firstSeat);
  } catch (error) {
    destroy();
    throw error;
  }

  return {
    moveTo,
    turn: (horizontal, vertical) => {
      cancelAnimationFrame(animation);
      aim(yaw + horizontal * radians, pitch + vertical * radians);
    },
    lookToWindow: () => {
      if (!seat.window) return;
      const [x, y, z] = seat.window.center;
      const [eyeX, eyeY, eyeZ] = seat.eye;
      const dx = x - eyeX;
      const dy = y - eyeY - layout.windowWidth * 0.12;
      const dz = z - eyeZ - layout.windowHeight * 0.09;
      animateAim(Math.atan2(dx, dy), Math.atan2(dz, Math.hypot(dx, dy)));
    },
    reset: () => animateAim(seat.rearFacing ? Math.PI : 0, 0),
    destroy,
  };
}
