import { useEffect, useMemo, useRef, useState } from "react";
import { completedJourneyUrl, journeyUrl, usualJourneyUrl } from "../data/hosting";
import { routeFor } from "../data/routes";
import type { Observation, Track } from "../data/types";
import { journeyAirports, type Airport, type CompletedLeg, type Journey, type JourneyPoint, type UsualRoute } from "../journey/types";

export function regionalJourney(track: Track): Journey {
  const latest = track.latest;
  const byTime = new Map<number, JourneyPoint>();
  for (const sample of [...track.history, latest]) {
    if (sample.position_time === null || sample.id !== latest.id ||
        sample.session_id !== latest.session_id || sample.callsign !== latest.callsign) continue;
    const meters = sample.alt_baro_m ?? sample.alt_geom_m;
    byTime.set(sample.position_time, {
      time: sample.position_time, lat: sample.lat, lon: sample.lon,
      altitude_ft: meters === null ? null : Math.round(meters / 0.3048), estimated: false,
    });
  }
  return {
    id: track.id, callsign: latest.callsign ?? latest.provider_id, status: "regional",
    origin: null, destination: null,
    source: latest.mode === "simulated" ? "Simulated observations" : latest.provider,
    points: [...byTime.values()].sort((a, b) => a.time - b.time),
  };
}

function lookupParams(track: Track) {
  const { callsign, mode, provider_id, position_time } = track.latest;
  if (mode !== "live" || !callsign?.trim() || position_time === null || !/^[a-f0-9]{6}$/i.test(provider_id)) return null;
  return new URLSearchParams({
    callsign: callsign.replace(/\s/g, "").toUpperCase(), observed_at: String(Math.floor(position_time)), hex: provider_id.toLowerCase(),
  });
}

function inDatedLookupWindow(params: URLSearchParams, now: number) {
  return now - Number(params.get("observed_at")) <= 180;
}

type Lookup = { anchor: Track; journey: Journey | null; message?: string };

const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const epoch = (value: unknown): value is number => typeof value === "number" && value > 0 && value < 1e11;
const coordinate = (value: unknown, limit: number) => typeof value === "number" && Math.abs(value) <= limit;
function airport(value: unknown): value is Airport | null {
  return value === null || (record(value) &&
    ["name", "city", "icao", "iata"].every(key => value[key] === null || typeof value[key] === "string"));
}
function providerJourney(value: unknown): value is Journey {
  return record(value) && (value.status === "airborne" || value.status === "arrived" || value.status === "completed") &&
    typeof value.id === "string" && typeof value.source === "string" && typeof value.callsign === "string" &&
    airport(value.origin) && airport(value.destination) && (value.plannedDestination == null || airport(value.plannedDestination)) &&
    [value.departureTime, value.arrivalTime].every(time => time == null || epoch(time)) &&
    Array.isArray(value.points) && value.points.every(point => record(point) && epoch(point.time) &&
      coordinate(point.lat, 90) && coordinate(point.lon, 180) && typeof point.estimated === "boolean" &&
      (point.altitude_ft === null || Number.isFinite(point.altitude_ft)));
}

function airportCode(value: unknown) {
  return typeof value === "string" && /^[A-Z0-9]{3,4}$/.test(value) ? value : null;
}

function usualRouteCallsign(observation: Observation | undefined) {
  if (observation?.mode !== "live") return;
  const callsign = observation.callsign?.replace(/\s/g, "").toUpperCase();
  const registration = observation.registration?.replace(/[-\s]/g, "").toUpperCase();
  if (callsign && /^[A-Z0-9][A-Z0-9-]{0,11}$/.test(callsign) && callsign !== observation.provider_id.toUpperCase() &&
      callsign.replace(/-/g, "") !== registration) return callsign;
}

export function useUsualRoute(observation: Observation | undefined, journey: Journey | null, loading: boolean, now: number): UsualRoute | null {
  const airports = journey && journeyAirports(journey);
  const bulkRoute = observation && routeFor(observation, now);
  const callsign = !loading && !bulkRoute && (airports?.canUseUsualDeparture || airports?.canUseUsualArrival)
    ? usualRouteCallsign(observation) : undefined;
  const aircraftId = observation?.id;
  const [lookup, setLookup] = useState<{ aircraftId: string; callsign: string; route: UsualRoute } | null>(null);

  useEffect(() => {
    setLookup(null);
    if (!aircraftId || !callsign) return;
    const request = { aircraftId, callsign };
    const controller = new AbortController();
    const params = new URLSearchParams({ callsign });
    async function load() {
      const response = await fetch(`${usualJourneyUrl}?${params}`, { signal: controller.signal, credentials: "omit", cache: "no-store" });
      if (!response.ok) return;
      const body: unknown = await response.json();
      if (controller.signal.aborted || !record(body) || body.callsign !== callsign) return;
      const route = { origin: airportCode(body.origin), destination: airportCode(body.destination) };
      if (route.origin || route.destination) setLookup({ ...request, route });
    }
    void load().catch(() => {});
    return () => controller.abort();
  }, [aircraftId, callsign]);

  if (bulkRoute) return { origin: bulkRoute.origin_iata ?? bulkRoute.origin, destination: bulkRoute.destination_iata ?? bulkRoute.destination };
  return lookup && lookup.aircraftId === aircraftId && lookup.callsign === callsign ? lookup.route : null;
}

const wallClock = () => Date.now() / 1000;

export function useJourney(track: Track | null, singapore: boolean, now = wallClock, inRegion = true) {
  const regionalContact = useRef(inRegion);
  useEffect(() => { regionalContact.current = inRegion; }, [inRegion]);
  const latestTrack = useRef(track);
  useEffect(() => { latestTrack.current = track; }, [track]);
  const [anchor, setAnchor] = useState(track);
  const [previous, setPrevious] = useState(track);
  const [result, setResult] = useState<Lookup | null>(null);
  const [point, setPoint] = useState<{ anchor: Track | null; time: number; request: number } | null>(null);
  if (track !== previous) {
    setPrevious(track);
    // A receiver session can restart during a flight. A different aircraft, callsign,
    // or a long absence needs a new dated lookup, even when the ICAO address is reused.
    const registration = track?.latest.registration?.replace(/[-\s]/g, "").toUpperCase();
    const priorRegistration = (previous?.latest.registration ?? anchor?.latest.registration)?.replace(/[-\s]/g, "").toUpperCase();
    if (!track || !previous || track.id !== previous.id || track.latest.mode !== previous.latest.mode ||
        (previous.latest.position_time === null && track.latest.position_time !== null) ||
        track.latest.callsign?.trim().toUpperCase() !== previous.latest.callsign?.trim().toUpperCase() ||
        (registration && priorRegistration && registration !== priorRegistration) ||
        (previous.latest.ground === true && track.latest.ground === false) ||
        Math.abs(track.latest.receipt_time - previous.latest.receipt_time) > 2 * 3600 ||
        (result?.anchor === anchor && result?.journey?.arrivalTime != null &&
         track.latest.ground === false && track.latest.receipt_time > result.journey.arrivalTime + 15 * 60)) {
      setAnchor(track);
    }
  }

  useEffect(() => {
    if (!anchor || !singapore) return;
    if (!lookupParams(anchor)) return;
    let pinned: URLSearchParams | null = null;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let confirmed: Journey | null = null;
    async function refresh() {
      if (!anchor || controller.signal.aborted) return;
      const latest = latestTrack.current;
      const params = pinned ?? (latest && lookupParams(latest));
      let retry = true;
      if (!document.hidden && params && (pinned || inDatedLookupWindow(params, now()))) {
        try {
          const response = await fetch(`${journeyUrl}?${params}`, { signal: controller.signal, credentials: "omit", cache: "no-store" });
          if (!response.ok) throw Error();
          const { journey, reason, retryable } = await response.json();
          if (controller.signal.aborted) return;
          if (journey === undefined) throw Error();
          if (journey !== null) {
            if (!providerJourney(journey) || journey.status === "completed" || journey.callsign !== params.get("callsign") ||
                (confirmed && journey.id !== confirmed.id)) throw Error();
            confirmed = journey;
            params.set("id", journey.id);
            pinned = params;
          }
          if (!journey && retryable !== true) confirmed = null;
          setResult({ anchor, journey: confirmed, message: typeof reason === "string" ? reason : undefined });
          retry = journey?.status === "airborne" || retryable === true;
        } catch {
          if (controller.signal.aborted) return;
          setResult({ anchor, journey: confirmed,
            message: confirmed ? "Journey update unavailable. Showing the last received track." : "Flight history is temporarily unavailable." });
        }
      }
      if (retry) timer = setTimeout(refresh, regionalContact.current ? 300_000 : 1_800_000);
    }
    void refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [anchor, singapore, now]);

  const regional = useMemo(() => track ? regionalJourney(track) : null, [track]);
  const current = singapore && result?.anchor === anchor ? result : null;
  const pending = !current && singapore && track && lookupParams(track);
  return {
    journey: current?.journey ?? regional,
    loading: !!pending && inDatedLookupWindow(pending, now()),
    message: current?.message,
    selectedTime: point?.anchor === anchor ? point?.time ?? null : null,
    locateRequest: point?.anchor === anchor ? point?.request : undefined,
    selectTime: (time: number) => setPoint(previous => ({ anchor, time, request: (previous?.request ?? 0) + 1 })),
  };
}

type CompletedReplay =
  | { phase: "loading"; leg: CompletedLeg }
  | { phase: "unavailable"; leg: CompletedLeg; message: string }
  | { phase: "ready"; journey: Journey; message?: string; point?: { time: number; request: number } };

export type CompletedLookup =
  | { phase: "idle" | "loading" }
  | { phase: "unavailable"; message: string }
  | { phase: "results"; date: string; legs: CompletedLeg[]; message?: string; replay?: CompletedReplay };

function completedLeg(value: unknown): value is CompletedLeg {
  return record(value) && typeof value.icao === "string" && /^[a-f0-9]{6}$/i.test(value.icao) &&
    epoch(value.start) && (value.callsign === null || typeof value.callsign === "string") &&
    airport(value.origin) && airport(value.destination) &&
    (value.direction === "arrival" || value.direction === "departure") &&
    (value.eventTime === null || epoch(value.eventTime));
}

async function fetchArchive(params: URLSearchParams, signal: AbortSignal) {
  const response = await fetch(`${completedJourneyUrl}?${params}`, { signal, credentials: "omit", cache: "no-store" });
  if (!response.ok) throw Error();
  const body: unknown = await response.json();
  if (!record(body)) throw Error();
  return { legs: body.legs, journey: body.journey, message: typeof body.reason === "string" ? body.reason : undefined };
}

export function useCompletedJourney() {
  const [state, setState] = useState<CompletedLookup | null>(null);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  const unavailable = "The completed-flight archive is temporarily unavailable. Try again shortly.";
  function startRequest() {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    return controller.signal;
  }

  async function search(date: string) {
    const signal = startRequest();
    setState({ phase: "loading" });
    try {
      const { legs, message } = await fetchArchive(new URLSearchParams({ date }), signal);
      if (signal.aborted) return;
      if (legs === null) {
        setState({ phase: "unavailable", message: message ?? unavailable });
        return;
      }
      if (!Array.isArray(legs) || !legs.every(completedLeg)) throw Error();
      setState({ phase: "results", date, legs, message });
    } catch {
      if (!signal.aborted) setState({ phase: "unavailable", message: unavailable });
    }
  }

  async function openLeg(leg: CompletedLeg) {
    if (state?.phase !== "results") return;
    const signal = startRequest();
    setState({ ...state, replay: { phase: "loading", leg } });
    const params = new URLSearchParams({ date: state.date, icao: leg.icao, start: String(leg.start) });
    try {
      const { journey, message } = await fetchArchive(params, signal);
      if (signal.aborted) return;
      if (journey === null) {
        setState({ ...state, replay: { phase: "unavailable", leg, message: message ?? "The track for this flight is unavailable." } });
        return;
      }
      if (!providerJourney(journey) || journey.status !== "completed" || journey.source !== "FlyItalyADSB") throw Error();
      setState({ ...state, replay: { phase: "ready", journey, message } });
    } catch {
      if (!signal.aborted) setState({ ...state, replay: { phase: "unavailable", leg, message: unavailable } });
    }
  }

  return {
    state, search, openLeg,
    back: () => {
      active.current?.abort();
      if (state?.phase === "results") setState({ phase: "results", date: state.date, legs: state.legs, message: state.message });
    },
    open: () => { active.current?.abort(); setState({ phase: "idle" }); },
    close: () => { active.current?.abort(); setState(null); },
    selectTime: (time: number) => setState(current => {
      if (current?.phase !== "results" || current.replay?.phase !== "ready") return current;
      const point = { time, request: (current.replay.point?.request ?? 0) + 1 };
      return { ...current, replay: { ...current.replay, point } };
    }),
  };
}
