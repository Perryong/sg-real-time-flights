import { COVERAGE_RADIUS_KM } from "../data/coverage";
import {
  Plane,
  ChevronRight,
  Radio,
  ArrowUpRight,
  ArrowDownRight,
  Search,
} from "lucide-react";
import type { Track, Mode, FeedStatus } from "../data/types";
import ProviderCredits from "./ProviderCredits";
import {changiIntent,intentLabel,routeFor} from "../data/routes";
import {OfficialBoards} from "./RouteDetails";
import { freshness } from "../data/freshness";
import type { ChangiTrafficView, TrafficFilter } from "../data/trafficFilters";

const changiViews = [
  ["inbound", "Likely arrivals"],
  ["outbound", "Likely departures"],
  ["nearby", "Nearby traffic"],
] as const satisfies ReadonlyArray<readonly [ChangiTrafficView, string]>;

interface Props {
  compact?: boolean;
  hidden?: boolean;
  regionName?:string;
  airportCodes?:string;
  isChangi?:boolean;
  radius?:number;
  sources?: FeedStatus["sources"];
  tracks: Track[];
  visibleTracks: Track[];
  changiTraffic?: { view: ChangiTrafficView; onChange: (view: ChangiTrafficView) => void };
  selected: string | null;
  onSelect: (id: string) => void;
  now: number;
  mode: Mode;
  query: string;
  setQuery: (v: string) => void;
  filter: TrafficFilter;
  setFilter: (v: TrafficFilter) => void;
  onDemo: () => void;
  unavailable: boolean;
}

export default function TrafficList(p: Props) {
  if (p.hidden) return null;
  const live = p.mode === "live";
  const regionalAirport=p.airportCodes!==undefined;
  const { changiTraffic, visibleTracks } = p;
  const summary = (
      <div className="summary-grid">
        <div>
          <strong>{p.tracks.length.toString().padStart(2, "0")}</strong>
          <span>{p.mode === "live" ? "TRACKED" : "SIMULATED"}</span>
        </div>
        <div>
          <strong>
            {p.tracks
              .filter((t) => t.latest.ground === false)
              .length.toString()
              .padStart(2, "0")}
          </strong>
          <span>AIRBORNE</span>
        </div>
      </div>
  );
  return (
    <section className="traffic-panel panel" aria-label="Aircraft list">
      <div className="traffic-title">
        <div>
          <span className="eyebrow">{(regionalAirport?'Malaysia':p.regionName??'Singapore').toUpperCase()} AIRSPACE</span>
          <h1>
            {regionalAirport?p.regionName:p.isChangi===false?p.regionName+" airspace":"Changi Observatory"}{!regionalAirport&&<span>↗</span>}
          </h1>
        </div>
        {!regionalAirport&&<span className="airport-code">{p.isChangi===false?"LIVE":"SIN"}</span>}
      </div>
      <div className="region-line">
        <span className="tiny-dot" /> {regionalAirport?[p.airportCodes,`${p.radius} km around this airport`].filter(Boolean).join(' · '):p.isChangi===false?"Regional coverage · not worldwide":"WSSS · Singapore Changi International"}
      </div>
      {!p.compact && summary}
      {changiTraffic && (
        <div className="tabs changi-traffic-views" role="group" aria-label="Changi traffic">
          {changiViews.map(([view, label]) => (
            <button type="button" key={view} aria-pressed={changiTraffic.view === view} onClick={() => changiTraffic.onChange(view)}>
              {label}
            </button>
          ))}
        </div>
      )}
      <div className="traffic-tools">
        <label className="panel-search">
          <Search size={15} />
          <input
            value={p.query}
            onChange={(e) => p.setQuery(e.target.value)}
            placeholder={live ? "Flight number or callsign" : p.compact ? "Find aircraft" : "Find callsign or aircraft…"}
            aria-label="Search aircraft"
          />
          <kbd>/</kbd>
        </label>
        <details className="flight-filters" open={!p.compact}>
          <summary>Flight filters</summary>
          <div className="flight-filter-options">
            {p.compact && summary}
            <div className="tabs" aria-label="Traffic filter">
              {([["all", "All aircraft"], ["airborne", "Airborne"]] as const).map(([filter, label]) => (
                <button
                  key={filter}
                  className={p.filter === filter ? "active" : ""}
                  aria-pressed={p.filter === filter}
                  onClick={() => p.setFilter(filter)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </details>
      </div>
      {changiTraffic && <OfficialBoards />}
      <div className="list-caption">
        <span>{visibleTracks.length} AIRCRAFT</span>
        <span>ALTITUDE / SPEED</span>
      </div>
      <div className="traffic-scroll">
        {visibleTracks.map((t) => {
          const o = t.latest,
            state = freshness(o.position_time, p.now),
            route = routeFor(o,p.now), intent=changiTraffic?changiIntent(o,p.now):null;
          return (
            <button
              className={`flight-row ${p.selected === t.id ? "selected" : ""}`}
              key={t.id}
              onClick={() => p.onSelect(t.id)}
              aria-label={`Select ${o.callsign ?? o.provider_id}`}
            >
              <span className="flight-icon">
                <Plane
                  size={20}
                  style={{ transform: `rotate(${(o.track_deg ?? 0) - 45}deg)` }}
                />
              </span>
              <span className="flight-identity">
                <strong>{o.callsign ?? o.provider_id}</strong>
                {intent && <small className={`route-intent ${intent}`}>{intentLabel[intent]}</small>}
                {p.mode === "live" && route && <small>Usual route · {route.origin_iata??route.origin} → {route.destination_iata??route.destination}</small>}
                <small>
                  {o.aircraft_type ?? "Unknown type"} <i>·</i>{" "}
                  {state === "fresh"
                    ? p.mode === "live"
                      ? "Observed"
                      : "Synthetic"
                    : state}
                </small>
              </span>
              <span className="flight-numbers">
                <strong>
                  {o.alt_baro_m === null
                    ? "—"
                    : Math.round(o.alt_baro_m / 0.3048).toLocaleString()}{" "}
                  <small>ft</small>
                </strong>
                <small>
                  {o.speed_mps === null
                    ? "Unknown"
                    : `${Math.round((o.speed_mps * 3600) / 1852)} kt`}
                  {(o.vertical_rate_mps ?? 0) > 0 ? (
                    <ArrowUpRight size={11} />
                  ) : (o.vertical_rate_mps ?? 0) < 0 ? (
                    <ArrowDownRight size={11} />
                  ) : null}
                </small>
              </span>
              <ChevronRight className="row-chevron" size={13} />
            </button>
          );
        })}
        {!visibleTracks.length && (
          <div className="empty-list">
            <span className="empty-radar">
              <Radio size={28} />
            </span>
            <h3>
              {p.query || (changiTraffic && p.tracks.length > 0 && !p.unavailable)
                ? "No matching aircraft"
                : p.unavailable
                  ? "Waiting for observations"
                  : "No aircraft reported"}
            </h3>
            <p>
              {p.query
                ? live ? "Try a flight number, callsign, or registration." : "Try another callsign or identifier."
                : p.unavailable
                  ? "The live feed is unavailable. Check Sources & accuracy for its status, or explore the separate demo."
                  : "No aircraft match this filter in the current snapshot."}
            </p>
            {p.unavailable && !p.query && (
              <button className="primary-button" onClick={p.onDemo}>
                Explore simulated traffic <ChevronRight size={14} />
              </button>
            )}
          </div>
        )}
      </div>
      <div className="list-footer">
        <span className="tiny-dot" />{" "}
        {p.mode === "live" ? (
          <span>
            <ProviderCredits sources={p.sources} />
            {p.unavailable ? " · unavailable" : " · observations"}
          </span>
        ) : "Synthetic scenario · not real flights"}
        <span>{p.radius??COVERAGE_RADIUS_KM} km</span>
      </div>
    </section>
  );
}
