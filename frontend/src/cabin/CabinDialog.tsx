import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { ArrowLeft, ArrowUpRight, ChevronUp, X } from "lucide-react";
import CabinPreview from "./CabinPreview";
import { cabin, cabinRows, defaultCabinSeat } from "./layout";
import "./cabin.css";

const seatNavigation = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
} as const;

type Props = { onClose: () => void; returnFocus: HTMLButtonElement | null };

export default function CabinDialog({ onClose, returnFocus }: Props) {
  const [seat, selectSeat] = useState(defaultCabinSeat);
  const [step, changeStep] = useState<"map" | "preview">("map");
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const selectedButton = useRef<HTMLButtonElement>(null);
  const focusSeat = useRef(false);
  const map = useRef<HTMLDivElement>(null);
  const mapScroll = useRef<number | null>(null);
  const title = useId();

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
    if (mapScroll.current === null) {
      const buttonTop = button.getBoundingClientRect().top - scroll.getBoundingClientRect().top;
      scroll.scrollTop += buttonTop - (scroll.clientHeight - button.offsetHeight) / 2;
    } else {
      scroll.scrollTop = mapScroll.current;
      button.focus({ preventScroll: true });
    }
  }, [step]);

  useLayoutEffect(() => {
    if (!focusSeat.current) return;
    focusSeat.current = false;
    selectedButton.current?.focus();
  }, [seat]);

  function moveSelection(event: KeyboardEvent<HTMLButtonElement>) {
    if (!Object.hasOwn(seatNavigation, event.key)) return;
    event.preventDefault();
    const [rows, columns] = seatNavigation[event.key as keyof typeof seatNavigation];
    const row = Math.min(cabinRows.length - 1, Math.max(0, seat.row - 1 + rows));
    const column = Math.min(cabin.columns.length - 1, Math.max(0, cabin.columns.indexOf(seat.column) + columns));
    const next = cabinRows[row].seats[column];
    if (next === seat) return;
    focusSeat.current = true;
    selectSeat(next);
  }

  function dismiss() {
    dialog.current?.close();
    if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
    onClose();
  }

  function openPreview() {
    mapScroll.current = map.current?.scrollTop ?? 0;
    changeStep("preview");
  }

  return (
    <dialog
      ref={dialog}
      className={`cabin-dialog cabin-dialog--${step}`}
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
        <h2 id={title}>Example cabin</h2>
        <button ref={closeButton} type="button" className="cabin-close" aria-label="Close cabin" onClick={dismiss}>
          <span>Close cabin</span><X size={19} />
        </button>
      </header>
      <div className="cabin-body">
        <div className="cabin-map">
          <div className="cabin-orientation">
            <div><ChevronUp size={15} />Nose</div>
            <div className="cabin-columns" aria-hidden="true">
              <span />
              {cabin.columns.map((letter) => <span key={letter} className={`cabin-column-${letter}`}>{letter}</span>)}
            </div>
          </div>
          <div
            ref={map}
            className="cabin-seat-scroll"
            role="region"
            aria-label="Seat map"
            onScroll={(event) => {
              if (step === "preview" && event.currentTarget.clientHeight > 0) mapScroll.current = event.currentTarget.scrollTop;
            }}
          >
            <div className="cabin-fuselage">
              {cabinRows.map((row) => {
                const overWing = row.number >= cabin.wing.firstRow && row.number <= cabin.wing.lastRow;
                return (
                  <div key={row.number} className={`cabin-row${overWing ? " cabin-row--wing" : ""}`}>
                    <span className="cabin-row-number" aria-hidden="true">{row.number.toString().padStart(2, "0")}</span>
                    {row.seats.map((option) => (
                      <button
                        key={option.id}
                        ref={seat === option ? selectedButton : undefined}
                        type="button"
                        className={`cabin-seat cabin-column-${option.column}`}
                        aria-label={option.id}
                        aria-pressed={seat === option}
                        tabIndex={seat === option ? 0 : -1}
                        title={`${option.id} · ${option.positionLabel} · ${option.wingLabel}`}
                        onKeyDown={moveSelection}
                        onClick={() => selectSeat(option)}
                      >
                        {option.column}
                      </button>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
          <div className="cabin-selection">
            <span className="cabin-wing-legend"><span /> Wing rows {cabin.wing.firstRow}–{cabin.wing.lastRow}</span>
            <p className="cabin-seat-summary" aria-live="polite">
              <strong>{seat.id}</strong><span>·</span>{seat.positionLabel}<span>·</span>{seat.wingLabel}
            </p>
            {step === "map" && (
              <button type="button" className="cabin-preview-trigger" onClick={openPreview}>
                Preview from {seat.id}<ArrowUpRight size={17} />
              </button>
            )}
          </div>
        </div>
        {step === "preview" && (
          <div className="cabin-preview">
            <button className="cabin-back" type="button" onClick={() => changeStep("map")}>
              <ArrowLeft size={16} />Back to seat map
            </button>
            <CabinPreview seat={seat} />
          </div>
        )}
      </div>
    </dialog>
  );
}
