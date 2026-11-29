import {ExternalLink} from 'lucide-react';
import {flightIdentity} from '../data/flightIdentity';
import type {Observation} from '../data/types';
import {changiIntent,intentLabel,routeFor} from '../data/routes';

const singaporeDate = new Intl.DateTimeFormat('en-SG', {
  timeZone: 'Asia/Singapore',
  dateStyle: 'long',
});

function flightStatusUrl(o: Observation, hasMatchingRoute: boolean) {
  const identity = flightIdentity(o);
  if (!identity || (identity.needsRouteEvidence && !hasMatchingRoute)) return null;

  const flight = identity.passengerNumber ?? identity.callsign;
  const observed = new Date((o.position_time ?? o.receipt_time) * 1000);
  if (Number.isNaN(observed.getTime())) return null;

  const query = `${flight} flight status ${singaporeDate.format(observed)}`;
  return `https://www.google.com/search?${new URLSearchParams({q: query})}`;
}

export function OfficialBoards() {
  return <nav className="flight-board-links" aria-label="Official Changi flight boards">
    <span>Schedules & gates</span>
    <a href="https://www.changiairport.com/en/fly/flight-information/arrivals.html" target="_blank" rel="noreferrer" aria-label="Official Changi arrivals">Arrivals ↗</a>
    <a href="https://www.changiairport.com/en/fly/flight-information/departures.html" target="_blank" rel="noreferrer" aria-label="Official Changi departures">Departures ↗</a>
  </nav>;
}

export default function RouteDetails({observation:o,now,isChangi=true}:{observation:Observation;now:number;isChangi?:boolean}) {
  if(o.mode!=='live') return null;
  const route=routeFor(o,now),intent=isChangi?changiIntent(o,now):'unknown';
  const statusUrl = flightStatusUrl(o, Boolean(route));
  return <section className="route-details" aria-label={isChangi?"Changi route estimate":"Usual route"}>
    {isChangi&&<strong className={`route-intent ${intent}`}>{intentLabel[intent]}</strong>}
    {route ? <>
      <h3>Usual route · {route.origin_iata??route.origin} → {route.destination_iata??route.destination}</h3>
      <p>FlyItalyADSB observed this route {route.observed_count} times, most recently on {route.last_seen_day} (UTC).</p>
      <p>{intent==='inbound' ? 'This route ends at Changi and the current course points toward it.' : intent==='outbound' ? 'This route starts at Changi and the current course points away from it.' : 'Changi direction is unknown.'} Today’s destination is unconfirmed.</p>
    </> : <p>No recent matching route evidence in the regional feed. Nearby traffic may serve other airports or pass through.</p>}
    {statusUrl && <a className="primary-button flight-status-link" href={statusUrl} target="_blank" rel="noreferrer">
      Check flight status on Google <ExternalLink size={13} aria-hidden="true" />
    </a>}
    {isChangi&&<OfficialBoards />}
  </section>;
}
