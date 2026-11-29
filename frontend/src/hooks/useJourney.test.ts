// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Track } from "../data/types";
import type { Journey } from "../journey/types";
import { regionalJourney, useCompletedJourney, useJourney, useUsualRoute } from "./useJourney";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function aircraft(callsign: string | null, time = Math.floor(Date.now() / 1000)) {
  const id = "live:icao24:76b4ec";
  const track: Track = {
    id, session_id:"session", history:[],
    phase:{phase:"airborne",confidence:"low",candidate_runways:[],evidence_times:[],reasons:[],rule_version:"test"},
    latest:{
      id, provider:"receiver", provider_id:"76b4ec", session_id:"session", mode:"live", callsign,
      registration:"9V-MGL", aircraft_type:"B738", lat:1.36, lon:104, alt_baro_m:1000, alt_geom_m:null,
      position_time:time, receipt_time:time, provider_time:null, message_time:null, ground:false,
      speed_mps:null, track_deg:null, heading_deg:null, vertical_rate_mps:null,
      timestamp_quality:"derived", source_category:null, quality:{}, raw:{},
    },
  };
  return track;
}
const leg = (track:Track) => ({ ...regionalJourney(track), status:"airborne", id:"pinned-dated-leg" });
const response = (journey: unknown) => new Response(JSON.stringify({journey}));
const airport = { iata: "SIN", icao: "WSSS", name: null, city: null, lat: null, lon: null };

it("uses complete bulk routes, skips complete confirmed routes and waits for a pending flight leg", () => {
  const track = aircraft("SIA132");
  const now = track.latest.receipt_time;
  const regional = regionalJourney(track);
  const confirmed: Journey = { ...regional, status: "airborne", origin: airport, plannedDestination: airport };
  const route = {
    provider: "flyitalyadsb" as const, callsign: "SIA132", origin: "WSSS", origin_iata: "SIN",
    destination: "WMKK", destination_iata: null, observed_count: 5,
    last_seen_day: new Date(now * 1000).toISOString().slice(0, 10), retrieved_at: now,
  };
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const { result, rerender } = renderHook(({ journey, loading, latest }) => useUsualRoute(latest, journey, loading, now),
    { initialProps: { journey: confirmed, loading: false, latest: track.latest } });
  expect(result.current).toBeNull();
  rerender({ journey: regional, loading: false, latest: { ...track.latest, route } });
  expect(result.current).toEqual({ origin: "SIN", destination: "WMKK" });
  rerender({ journey: regional, loading: true, latest: track.latest });
  expect(result.current).toBeNull();
  rerender({ journey: regional, loading: false, latest: { ...track.latest, mode: "recorded" } });
  expect(result.current).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});

it("uses only supported history airports for the selected callsign and ignores a superseded response", async () => {
  const first = aircraft("SIA132");
  const second = aircraft(" sia 131 ");
  let delayed!: (response: Response) => void;
  const fetch = vi.fn()
    .mockImplementationOnce(() => new Promise(resolve => { delayed = resolve; }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ callsign: "SIA131", origin: "K1A0", destination: "?" })));
  vi.stubGlobal("fetch", fetch);
  const { result, rerender } = renderHook((track: Track) => useUsualRoute(track.latest,
    regionalJourney(track), false, track.latest.receipt_time), { initialProps: first });

  rerender(second);
  await waitFor(() => expect(result.current).toEqual({ origin: "K1A0", destination: null }));
  expect(fetch).toHaveBeenLastCalledWith("/api/journey/usual?callsign=SIA131", expect.objectContaining({ credentials: "omit" }));
  expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
  await act(async () => delayed(new Response(JSON.stringify({ callsign: "SIA132", origin: "SIN", destination: "KUL" }))));
  expect(result.current).toEqual({ origin: "K1A0", destination: null });
});

it.each(["9v-mgl", "76b4ec"])("does not request route history for aircraft identity %s", callsign => {
  const track = aircraft(callsign);
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const { result } = renderHook(() => useUsualRoute(track.latest, regionalJourney(track), false, track.latest.receipt_time));
  expect(result.current).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});

it("uses callsign history when a dated lookup cannot use the selected aircraft observation", async () => {
  const now = Math.floor(Date.now() / 1000);
  const clock = () => now;
  const track = aircraft("SIA132", now - 181);
  const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ callsign: "SIA132", origin: null, destination: "SIN" })));
  vi.stubGlobal("fetch", fetch);
  const { result } = renderHook(() => {
    const history = useJourney(track, true, clock);
    return useUsualRoute(track.latest, history.journey, history.loading, now);
  });
  await waitFor(() => expect(result.current).toEqual({ origin: null, destination: "SIN" }));
  expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/journey/usual?callsign=SIA132", expect.any(Object));
});

const archiveLeg = {
  icao: "76b4ec", start: 1795478400, callsign: "SIA132",
  origin: null, destination: null, direction: "arrival" as const, eventTime: 1795482000,
};
const archiveResponse = (legs: unknown, reason?: string) => new Response(JSON.stringify({ legs, reason }));

it("browses by date, opens repeated callsigns by address and start, and returns to the same results", async () => {
  const earlier = { ...archiveLeg, start: archiveLeg.start - 3600, eventTime: archiveLeg.eventTime - 3600 };
  const legs = [archiveLeg, earlier];
  const journey = { ...leg(aircraft("SIA132")), status: "completed", source: "FlyItalyADSB", id: "archive-leg" };
  const fetch = vi.fn().mockResolvedValueOnce(archiveResponse(legs, "Only arrivals are available."))
    .mockResolvedValueOnce(response(journey)).mockResolvedValueOnce(response({ ...journey, id: "archive-earlier-leg" }));
  vi.stubGlobal("fetch", fetch);
  const { result } = renderHook(() => useCompletedJourney());
  act(() => result.current.open());

  await act(() => result.current.search("2026-11-24"));
  expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/journey/completed?date=2026-11-24",
    expect.objectContaining({ credentials: "omit" }));
  expect(result.current.state).toMatchObject({ phase: "results", date: "2026-11-24", legs, message: "Only arrivals are available." });

  await act(() => result.current.openLeg(archiveLeg));
  expect(fetch.mock.lastCall?.[0]).toBe(`/api/journey/completed?date=2026-11-24&icao=76b4ec&start=${archiveLeg.start}`);
  expect(result.current.state).toMatchObject({ replay: { phase: "ready", journey } });
  act(() => result.current.back());
  expect(result.current.state).toMatchObject({ phase: "results", date: "2026-11-24", legs });
  expect(result.current.state).not.toHaveProperty("replay");
  expect(fetch).toHaveBeenCalledTimes(2);

  await act(() => result.current.openLeg(earlier));
  expect(fetch.mock.lastCall?.[0]).toBe(`/api/journey/completed?date=2026-11-24&icao=76b4ec&start=${earlier.start}`);
  expect(result.current.state).toMatchObject({ replay: { phase: "ready", journey: { id: "archive-earlier-leg" } } });
});

it("distinguishes a date with no observations from unavailable coverage and ignores a superseded search", async () => {
  let delayed!: (r: Response) => void;
  const fetch = vi.fn().mockImplementationOnce(() => new Promise(resolve => { delayed = resolve; }))
    .mockResolvedValueOnce(archiveResponse([])).mockResolvedValueOnce(archiveResponse(null, "Archive coverage is unavailable."));
  vi.stubGlobal("fetch", fetch);
  const { result } = renderHook(() => useCompletedJourney());
  act(() => result.current.open());
  act(() => { void result.current.search("2026-11-23"); });
  await act(() => result.current.search("2026-11-24"));
  expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
  await act(async () => delayed(archiveResponse([archiveLeg])));
  expect(result.current.state).toMatchObject({ phase: "results", date: "2026-11-24", legs: [] });

  await act(() => result.current.search("2026-11-25"));
  expect(result.current.state).toMatchObject({ phase: "unavailable", message: "Archive coverage is unavailable." });
});

it("aborts an in-flight replay when closing the archive", async () => {
  const missingCallsign = { ...archiveLeg, callsign: null };
  let delayed!: (r: Response) => void;
  const fetch = vi.fn().mockResolvedValueOnce(archiveResponse([missingCallsign]))
    .mockImplementationOnce(() => new Promise(resolve => { delayed = resolve; }));
  vi.stubGlobal("fetch", fetch);
  const { result } = renderHook(() => useCompletedJourney());
  act(() => result.current.open());
  await act(() => result.current.search("2026-11-24"));
  act(() => { void result.current.openLeg(missingCallsign); });
  act(() => result.current.close());
  expect(fetch.mock.calls[1][1].signal.aborted).toBe(true);
  await act(async () => delayed(response({ ...leg(aircraft(null)), status: "completed", source: "FlyItalyADSB" })));
  expect(result.current.state).toBeNull();
});

it("keeps the selection pinned across feed updates and drops a late response after switching legs", async () => {
  const first = aircraft("SIA132");
  const next = aircraft("SIA131", first.latest.receipt_time + 60);
  let delayed!: (r: Response) => void;
  const fetch = vi.fn().mockImplementationOnce(() => new Promise(resolve => { delayed = resolve; }))
    .mockResolvedValue(response(leg(next)));
  vi.stubGlobal("fetch", fetch);
  const {result,rerender} = renderHook((track:Track) => useJourney(track, true), {initialProps:first});
  rerender(aircraft("SIA132", first.latest.receipt_time + 10));
  expect(fetch).toHaveBeenCalledTimes(1);
  rerender(next);
  await waitFor(() => expect(result.current.journey?.status).toBe("airborne"));
  await act(async () => delayed(response(leg(first))));
  expect(result.current.journey?.callsign).toBe("SIA131");
  const sameCallLater = aircraft("SIA131", next.latest.receipt_time + 86400);
  fetch.mockResolvedValueOnce(response(null));
  rerender(sameCallLater);
  expect(result.current.journey?.status).toBe("regional");
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(new URL(String(fetch.mock.lastCall?.[0]), "https://example.test").searchParams.get("observed_at")).toBe(String(sameCallLater.latest.position_time));
});

it("shows local evidence for a missing callsign and excludes another leg's observations", () => {
  const track = aircraft(null);
  track.history = [{ ...track.latest, callsign: "OTHER1", position_time: track.latest.position_time! - 10 }];
  Object.assign(track.latest, {alt_baro_m: 0, alt_geom_m: 10});
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const {result} = renderHook(() => useJourney(track,true));
  expect(fetch).not.toHaveBeenCalled();
  expect(result.current.journey?.points).toHaveLength(1);
  expect(result.current.journey?.points[0].altitude_ft).toBe(0);
});

it("keeps the regional track usable if a provider response contains an invalid timestamp", async () => {
  const track = aircraft("SIA132");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response({...leg(track), points:[{time:"unknown"}]})));
  const {result} = renderHook(() => useJourney(track, true));
  await waitFor(() => expect(result.current.message).toMatch(/temporarily unavailable/));
  expect(result.current.journey?.status).toBe("regional");
});

it("retries an unconfirmed departure with its latest observation before freezing its bookmark", async () => {
  vi.useFakeTimers();
  try {
    const first = aircraft("SIA132");
    const next = aircraft("SIA132",first.latest.receipt_time + 300);
    const fetch = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({journey:null,retryable:true})))
      .mockResolvedValueOnce(response(leg(next))).mockResolvedValueOnce(response(leg(next)));
    vi.stubGlobal("fetch",fetch);
    const {rerender} = renderHook((track:Track) => useJourney(track,true),{initialProps:first});
    await act(async () => {});
    rerender(next);
    await act(async () => { await vi.advanceTimersByTimeAsync(300_000); });
    rerender(aircraft("SIA132",next.latest.receipt_time + 300));
    await act(async () => { await vi.advanceTimersByTimeAsync(300_000); });
    const queries = fetch.mock.calls.map(([url]) => new URL(url,"https://example.test").searchParams);
    expect(queries.map(q => q.get("observed_at"))).toEqual(
      [first.latest.position_time,next.latest.position_time,next.latest.position_time].map(String));
    expect(queries[2].get("id")).toBe("pinned-dated-leg");
  } finally {vi.useRealTimers();}
});

it("retains the leg when the new receiver omits registration, and clears history on a withheld result", async () => {
  vi.useFakeTimers();
  try {
    const first = aircraft("SIA132");
    const fetch = vi.fn().mockResolvedValueOnce(response(leg(first)))
      .mockResolvedValueOnce(new Response(JSON.stringify({journey:null,reason:"Flight unavailable."})));
    vi.stubGlobal("fetch",fetch);
    const {result,rerender} = renderHook((track:Track) => useJourney(track,true),{initialProps:first});
    await act(async () => {});
    const updated = aircraft("SIA132", first.latest.receipt_time + 15);
    updated.latest.registration = null;
    rerender(updated);
    expect(result.current.journey?.status).toBe("airborne");
    expect(fetch).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(300_000); });
    expect(result.current.journey?.status).toBe("regional");
    expect(result.current.message).toBe("Flight unavailable.");
    await act(async () => { await vi.advanceTimersByTimeAsync(300_000); });
    expect(fetch).toHaveBeenCalledTimes(2);
  } finally {vi.useRealTimers();}
});
