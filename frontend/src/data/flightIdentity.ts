import type {Observation} from './types';

const iataByIcao = new Map([
  ['AFR', 'AF'],
  ['AIC', 'AI'],
  ['ANA', 'NH'],
  ['AXM', 'AK'],
  ['BAW', 'BA'],
  ['CEB', '5J'],
  ['CPA', 'CX'],
  ['ETD', 'EY'],
  ['GIA', 'GA'],
  ['HVN', 'VN'],
  ['IGO', '6E'],
  ['JAL', 'JL'],
  ['KAL', 'KE'],
  ['KLM', 'KL'],
  ['MAS', 'MH'],
  ['PAL', 'PR'],
  ['QFA', 'QF'],
  ['QTR', 'QR'],
  ['SIA', 'SQ'],
  ['TGW', 'TR'],
  ['THA', 'TG'],
  ['THY', 'TK'],
  ['UAE', 'EK'],
  ['VJC', 'VJ'],
]);

export const compactFlightIdentifier = (value: string) => value.toUpperCase().replace(/\s+/g, '');

export function flightIdentity(o: Observation) {
  const callsign = o.callsign?.trim();
  if (!callsign) return null;

  const normalized = compactFlightIdentifier(callsign);
  const registration = o.registration?.toUpperCase().replace(/[\s-]+/g, '');
  if (normalized === registration || normalized === o.provider_id.toUpperCase()) return null;

  const match = /^([A-Z]{2,3}|[A-Z]\d|\d[A-Z])(\d{1,4})([A-Z]?)$/.exec(normalized);
  if (!match) return null;

  const [, carrier, number, suffix] = match;
  const iata = suffix ? undefined : iataByIcao.get(carrier);
  return {
    callsign,
    passengerNumber: iata ? `${iata}${number}` : null,
    needsRouteEvidence: !registration && /^N[1-9](?:\d{0,4}|\d{0,3}[A-HJ-NP-Z])$/.test(normalized),
  };
}
