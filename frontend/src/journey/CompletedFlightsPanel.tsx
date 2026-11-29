import { ArrowRight, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { CompletedLookup } from "../hooks/useJourney";
import { FlyItalyAttribution } from "./FlyItalyAttribution";
import type { Airport, CompletedLeg } from "./types";

interface Props {
  state: CompletedLookup;
  children?: ReactNode;
  onSearch: (date: string) => void;
  onOpenLeg: (leg: CompletedLeg) => void;
  onBack: () => void;
  onClose: () => void;
}

const eventTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
});
const airportName = (airport: Airport | null) =>
  airport?.iata ?? airport?.icao ?? airport?.name ?? airport?.city ?? "Unknown airport";

export function CompletedFlightsPanel({ state, children, onSearch, onOpenLeg, onBack, onClose }: Props) {
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const selectedRow = useRef<HTMLButtonElement>(null);
  const resultsScroll = useRef(0);
  const results = state.phase === "results" ? state : null;
  const replay = results?.replay;
  const showingReplay = replay?.phase === "ready";
  useEffect(() => {
    if (!showingReplay && selectedRow.current?.isConnected && panel.current) {
      panel.current.scrollTop = resultsScroll.current;
      selectedRow.current.focus({ preventScroll: true });
      return;
    }
    if (panel.current) panel.current.scrollTop = 0;
    heading.current?.focus({ preventScroll: true });
  }, [showingReplay]);

  const now = new Date();
  const previousDate = (days: number) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - days)).toISOString().slice(0, 10);
  const yesterday = previousDate(1);
  const [date, setDate] = useState(yesterday);
  const archiveStatus = state.phase === "loading"
    ? "Searching the receiver archive…"
    : state.phase === "unavailable" ? state.message : results?.message;
  const replayStatus = replay?.phase === "loading"
    ? "Loading the flight track…"
    : replay?.phase === "unavailable" ? replay.message : undefined;

  return (
    <section id="completed-flights" ref={panel} className="details-panel completed-flights panel" aria-label="Completed flights">
      <header className="completed-flights-heading">
        <div>
          <h2 ref={heading} tabIndex={-1}>{showingReplay ? replay.journey.callsign : "Completed flights"}</h2>
          {showingReplay && results && <p>Flight start date · <time dateTime={results.date}>{results.date} UTC</time></p>}
        </div>
        {showingReplay && <button type="button" className="completed-flight-back" onClick={onBack}>Back to results</button>}
        <button type="button" className="icon-button" aria-label="Close completed flights" onClick={onClose}><X size={16} /></button>
      </header>
      <div hidden={showingReplay}>
        <p id="completed-date-help">Singapore Changi (SIN) flights by UTC start date. The previous seven days are available to search.</p>
        <form className="completed-flight-form" onSubmit={event => {
          event.preventDefault();
          onSearch(date);
        }}>
          <label>UTC date
            <input type="date" name="date" aria-describedby="completed-date-help" min={previousDate(7)} max={yesterday}
              value={date} onChange={event => setDate(event.currentTarget.value)} required />
          </label>
          <button type="submit" className="primary-button">Find flights</button>
        </form>
        <p className="journey-source"><FlyItalyAttribution /></p>
        <div className="completed-flight-feedback" role="status">
          {archiveStatus && <p>{archiveStatus}</p>}
          {results?.legs.length === 0 && <p>{results.message
            ? "No flights were found in the available archive data."
            : "No flights were observed at Singapore Changi for this UTC date."}</p>}
        </div>
        {results && results.legs.length > 0 && <>
          <h3 className="completed-flight-list-heading" id="completed-flight-list-heading">
            Observed flights · <time dateTime={results.date}>{results.date} UTC</time>
          </h3>
          <ul className="completed-flight-list" aria-labelledby="completed-flight-list-heading">
            {results.legs.map(leg => {
              const callsign = leg.callsign || `Aircraft ${leg.icao.toUpperCase()}`;
              const observedAt = leg.eventTime === null ? null : new Date(leg.eventTime * 1000);
              const timeLabel = observedAt ? `${eventTime.format(observedAt)} UTC` : "Time unavailable";
              const direction = leg.direction === "arrival" ? "Arrival" : "Departure";
              const origin = airportName(leg.origin);
              const destination = airportName(leg.destination);
              return (
                <li key={`${leg.icao}:${leg.start}:${leg.direction}`}>
                  <button type="button" className="completed-flight-row"
                    aria-label={`${callsign}, ${timeLabel}, ${direction}, ${origin} to ${destination}`}
                    onClick={event => {
                      setDate(results.date);
                      selectedRow.current = event.currentTarget;
                      resultsScroll.current = panel.current?.scrollTop ?? 0;
                      onOpenLeg(leg);
                    }}>
                    <strong>{callsign}</strong>
                    <span className="completed-flight-time">
                      {observedAt ? <time dateTime={observedAt.toISOString()}>{timeLabel}</time> : timeLabel}
                    </span>
                    <span>{direction}</span>
                    <span className="completed-flight-route">
                      <span>{origin}</span><ArrowRight size={12} aria-hidden="true" /><span>{destination}</span>
                    </span>
                  </button>
                  {replay && replay.phase !== "ready" && replay.leg === leg &&
                    <p className="completed-flight-feedback completed-flight-row-feedback" role="status">{replayStatus}</p>}
                </li>
              );
            })}
          </ul>
        </>}
      </div>
      {children}
    </section>
  );
}
