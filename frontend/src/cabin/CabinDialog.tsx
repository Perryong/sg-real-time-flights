import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ArrowLeft, ArrowUpRight, ChevronUp, X } from "lucide-react";
import CabinPreview from "./CabinPreview";
import { buildCabinLayout, demoCabinLayout, type CabinSeat } from "./layout";
import type { CabinProfile, CabinSource, SeatDimension } from "./profile";
import "./cabin.css";

const seatNavigation = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
} as const;

type Props = {
  onClose: () => void;
  returnFocus: HTMLButtonElement | null;
  profile?: CabinProfile;
  registration?: string;
  registrationSources?: readonly CabinSource[];
};

function dimensionLabel(dimension: SeatDimension) {
  return typeof dimension === "number" ? dimension : dimension.join("–");
}

export default function CabinDialog({ onClose, returnFocus, profile, registration, registrationSources }: Props) {
  const layout = useMemo(() => profile ? buildCabinLayout(profile) : demoCabinLayout, [profile]);
  const [selectedId, selectSeat] = useState(profile ? layout.rows[0].seats[0].id : "12A");
  const [step, changeStep] = useState<"map" | "preview">("map");
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const selectedButton = useRef<HTMLButtonElement>(null);
  const focusSeat = useRef(false);
  const map = useRef<HTMLDivElement>(null);
  const mapScroll = useRef<{ top: number; left: number } | null>(null);
  const title = useId();

  const rowIndex = layout.rows.findIndex((row) => row.seats.some(({ id }) => id === selectedId));
  const seat = layout.rows[rowIndex]?.seats.find(({ id }) => id === selectedId) ?? layout.rows[0].seats[0];
  const wingRows = layout.rows.filter((row) => row.seats[0]?.wingLabel === "Over the wing");
  const wide = layout.rows.some((row) => row.aisles.length > 1);
  const sources = new Map([...(profile?.sources ?? []), ...(registrationSources ?? [])]
    .map((source) => [source.url, source]));
  const cabinName = profile ? `${profile.aircraftName} cabin` : "Example cabin";

  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    closeButton.current?.focus();
    return () => {
      if (element.open) element.close();
    };
  }, []);

  useLayoutEffect(() => {
    if (step !== "map" || !map.current || !selectedButton.current) return;
    const scroll = map.current;
    const button = selectedButton.current;
    if (mapScroll.current) {
      scroll.scrollTo(mapScroll.current);
      button.focus({ preventScroll: true });
    } else if (!profile) {
      const buttonTop = button.getBoundingClientRect().top - scroll.getBoundingClientRect().top;
      scroll.scrollTop += buttonTop - (scroll.clientHeight - button.offsetHeight) / 2;
    }
  }, [step, profile]);

  useLayoutEffect(() => {
    if (!focusSeat.current) return;
    focusSeat.current = false;
    selectedButton.current?.focus();
  }, [seat]);

  function moveSelection(event: KeyboardEvent<HTMLButtonElement>) {
    if (!Object.hasOwn(seatNavigation, event.key)) return;
    event.preventDefault();
    const [rows, columns] = seatNavigation[event.key as keyof typeof seatNavigation];
    let next: CabinSeat | undefined;
    if (rows === 0) {
      const rowSeats = layout.rows[rowIndex].seats;
      next = rowSeats[rowSeats.indexOf(seat) + columns];
    } else {
      next = layout.rows[rowIndex + rows]?.seats.reduce((nearest, candidate) =>
        Math.abs(candidate.eye[0] - seat.eye[0]) < Math.abs(nearest.eye[0] - seat.eye[0]) ? candidate : nearest,
      );
    }
    if (!next || next === seat) return;
    focusSeat.current = true;
    selectSeat(next.id);
  }

  function dismiss() {
    dialog.current?.close();
    if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
    onClose();
  }

  function openPreview() {
    if (map.current) mapScroll.current = { top: map.current.scrollTop, left: map.current.scrollLeft };
    changeStep("preview");
  }

  return (
    <dialog
      ref={dialog}
      className={`cabin-dialog cabin-dialog--${step}${wide ? " cabin-dialog--wide" : ""}`}
      aria-labelledby={title}
      onCancel={(event) => { event.preventDefault(); dismiss(); }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        dismiss();
      }}
    >
      <header className="cabin-header">
        <div>
          <h2 id={title}>{cabinName}</h2>
          {profile && <p>{[profile.operator, profile.configuration, registration].filter(Boolean).join(" · ")}</p>}
        </div>
        <button ref={closeButton} type="button" className="cabin-close" aria-label="Close cabin" onClick={dismiss}>
          <span>Close cabin</span><X size={19} />
        </button>
      </header>
      <div className="cabin-body">
        <div className="cabin-map">
          <div className="cabin-orientation"><div><ChevronUp size={15} />Nose</div></div>
          <div
            ref={map}
            className="cabin-seat-scroll"
            role="region"
            aria-label="Seat map"
          >
            <div className="cabin-map-sheet">
              <div className="cabin-fuselage">
                {layout.rows.map((row, index) => (
                  <div key={row.number}>
                    {profile && (index === 0 || layout.rows[index - 1].cabinClass !== row.cabinClass) && (
                      <h3 className="cabin-class">{row.cabinClass}</h3>
                    )}
                    {row.featuresBefore.length > 0 && (
                      <p className="cabin-row-features">{row.featuresBefore.join(" · ")}</p>
                    )}
                    <div className={`cabin-row${wingRows.includes(row) ? " cabin-row--wing" : ""}`}>
                      <span className="cabin-row-number" aria-hidden="true">{row.number.toString().padStart(2, "0")}</span>
                      <div className="cabin-seat-track">
                        {row.seats.map((option) => (
                          <button
                            key={option.id}
                            ref={seat === option ? selectedButton : undefined}
                            type="button"
                            className={`cabin-seat${option.rearFacing ? " cabin-seat--rear" : ""}`}
                            style={{
                              left: `${50 + option.eye[0] / layout.bounds.halfWidth * 50}%`,
                              width: `${option.slotWidthM / layout.airframe.cabinWidthM * 100}%`,
                            }}
                            aria-label={option.id}
                            aria-pressed={seat === option}
                            tabIndex={seat === option ? 0 : -1}
                            title={`${option.id} · ${option.positionLabel} · ${option.wingLabel}`}
                            onKeyDown={moveSelection}
                            onClick={() => selectSeat(option.id)}
                          >
                            {option.column}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className="cabin-selection">
            {wingRows.length > 0 && (
              <span className="cabin-wing-legend"><span /> Wing rows {wingRows[0].number}–{wingRows.at(-1)!.number}</span>
            )}
            <div aria-live="polite">
              <p className="cabin-seat-summary">
                <strong>{seat.id}</strong><span>·</span>{seat.positionLabel}<span>·</span>{seat.wingLabel}
              </p>
              {profile && (
                <p className="cabin-seat-specs">
                  {[
                    seat.cabinClass,
                    seat.rearFacing ? "Rear-facing" : "",
                    seat.widthIn === undefined ? "" : `${dimensionLabel(seat.widthIn)} in width`,
                    seat.pitchIn === undefined ? "" : `${dimensionLabel(seat.pitchIn)} in pitch`,
                  ].filter(Boolean).join(" · ")}
                </p>
              )}
            </div>
            {step === "map" && (
              <button type="button" className="cabin-preview-trigger" onClick={openPreview}>
                Preview from {seat.id}<ArrowUpRight size={17} />
              </button>
            )}
            {profile && (
              <details className="cabin-sources">
                <summary>Layout sources</summary>
                <ul>{Array.from(sources.values(), (source) => (
                  <li key={source.url}><a href={source.url} target="_blank" rel="noreferrer">{source.label}</a></li>
                ))}</ul>
              </details>
            )}
          </div>
        </div>
        {step === "preview" && (
          <div className="cabin-preview">
            <button className="cabin-back" type="button" onClick={() => changeStep("map")}>
              <ArrowLeft size={16} />Back to seat map
            </button>
            <CabinPreview seat={seat} layout={layout} cabinName={cabinName} />
          </div>
        )}
      </div>
    </dialog>
  );
}
