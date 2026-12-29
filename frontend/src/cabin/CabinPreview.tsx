import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { RotateCcw, Scan } from "lucide-react";
import type { CabinLayout, CabinSeat } from "./layout";
import type { CabinScene } from "./CabinScene";

const arrowTurns = {
  ArrowLeft: [-8, 0],
  ArrowRight: [8, 0],
  ArrowUp: [0, 8],
  ArrowDown: [0, -8],
} as const;

export default function CabinPreview({ seat, layout, cabinName }: { seat: CabinSeat; layout: CabinLayout; cabinName: string }) {
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable">("loading");
  const viewport = useRef<HTMLDivElement>(null);
  const renderTarget = useRef<HTMLDivElement>(null);
  const lookControls = useRef<HTMLDivElement>(null);
  const controller = useRef<CabinScene | null>(null);
  const activeSeat = useRef(seat);
  const drag = useRef<{ pointer: number; x: number; y: number } | null>(null);
  const hint = useId();

  useLayoutEffect(() => {
    viewport.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    activeSeat.current = seat;
    controller.current?.moveTo(seat);
  }, [seat]);

  useEffect(() => {
    const target = renderTarget.current!;
    let active = true;
    const fail = () => {
      if (!active) return;
      controller.current?.destroy();
      controller.current = null;
      target.replaceChildren();
      if (lookControls.current?.contains(document.activeElement)) viewport.current?.focus({ preventScroll: true });
      setStatus("unavailable");
    };

    void import("./CabinScene").then(({ createCabinScene }) => {
      if (!active) return;
      controller.current = createCabinScene(target, layout, activeSeat.current, {
        onReady: () => { if (active) setStatus("ready"); },
        onError: fail,
      });
    }).catch(fail);
    return () => {
      active = false;
      controller.current?.destroy();
      controller.current = null;
    };
  }, [layout]);

  function turnWithKeys(event: KeyboardEvent<HTMLDivElement>) {
    if (!Object.hasOwn(arrowTurns, event.key) || status !== "ready") return;
    const [yaw, pitch] = arrowTurns[event.key as keyof typeof arrowTurns];
    event.preventDefault();
    event.stopPropagation();
    controller.current?.turn(yaw, pitch);
  }

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (status !== "ready" || !event.isPrimary || event.button !== 0) return;
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY };
  }

  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    const point = drag.current;
    if (!point || event.pointerId !== point.pointer) return;
    controller.current?.turn((point.x - event.clientX) * 0.28, (event.clientY - point.y) * 0.28);
    drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY };
  }

  function endDrag(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointer === event.pointerId) drag.current = null;
  }

  return (
    <>
      <div className="cabin-preview-title">
        <h3>{cabinName} · Seat {seat.id}</h3>
        <p>{layout.aircraftType ? "Some 3D details are approximate" : "Illustrative cabin and scenery"}</p>
        {seat.windowless && <p>This seat has no window.</p>}
      </div>
      <div
        ref={viewport}
        className={`cabin-view cabin-view--${status}`}
        role="region"
        aria-label="Cabin view"
        aria-describedby={status === "ready" ? hint : undefined}
        tabIndex={0}
        onKeyDown={turnWithKeys}
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
      >
        <div ref={renderTarget} className="cabin-view-render" aria-hidden="true" />
        {status !== "ready" && (
          <p className="cabin-view-message" role="status">
            {status === "loading" ? "Loading cabin preview…" : "3D preview unavailable"}
          </p>
        )}
      </div>
      {status !== "unavailable" && (
        <div className="cabin-preview-footer">
          <div ref={lookControls} className="cabin-look-controls">
            <button type="button" disabled={status !== "ready" || !seat.window} onClick={() => controller.current?.lookToWindow()}>
              <Scan size={16} />Look toward window
            </button>
            <button type="button" disabled={status !== "ready"} onClick={() => controller.current?.reset()}>
              <RotateCcw size={15} />Reset view
            </button>
          </div>
          <p className="cabin-preview-hint" id={hint}>Drag or use arrow keys to look around.</p>
        </div>
      )}
    </>
  );
}
