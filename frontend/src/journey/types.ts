export interface Airport {
  icao: string | null;
  iata: string | null;
  name: string | null;
  city: string | null;
  lat: number | null;
  lon: number | null;
}

export interface JourneyPoint {
  time: number;
  lat: number;
  lon: number;
  altitude_ft: number | null;
  estimated: boolean;
  gapBefore?: boolean;
}

export interface Journey {
  id: string;
  callsign: string;
  status: "airborne" | "arrived" | "completed" | "regional";
  origin: Airport | null;
  destination: Airport | null;
  plannedDestination?: Airport | null;
  source: string;
  points: JourneyPoint[];
  departureTime?: number | null;
  arrivalTime?: number | null;
}

export interface UsualRoute {
  origin: string | null;
  destination: string | null;
}

export function airportLabel(airport: Airport | null) {
  return airport?.iata || airport?.icao || airport?.name || airport?.city;
}

export function journeyAirports({ status, origin, destination, plannedDestination }: Journey) {
  const departure = status === "regional" ? null : origin;
  const actual = status === "regional" ? null : destination;
  const intended = status === "regional" || status === "completed" ? null : plannedDestination;
  const arrival = status !== "arrived" && intended && !airportLabel(actual) ? intended : actual;
  return {
    departure, arrival, intended,
    canUseUsualDeparture: status !== "completed" && !airportLabel(departure),
    canUseUsualArrival: status !== "completed" && status !== "arrived" && !airportLabel(arrival),
  };
}

export interface CompletedLeg {
  icao: string;
  start: number;
  callsign: string | null;
  origin: Airport | null;
  destination: Airport | null;
  direction: "arrival" | "departure";
  eventTime: number | null;
}

const JOURNEY_GAP_SECONDS = 15 * 60;

export function journeyTrackGap(previous: JourneyPoint, next: JourneyPoint) {
  return next.gapBefore === true || next.time - previous.time > JOURNEY_GAP_SECONDS;
}

export function journeySegmentBreak(previous: JourneyPoint, next: JourneyPoint) {
  return previous.estimated || next.estimated || journeyTrackGap(previous, next);
}
