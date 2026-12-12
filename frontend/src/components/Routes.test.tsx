// @vitest-environment jsdom
import React from 'react';
import {render,screen,cleanup,fireEvent,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import TrafficList from './TrafficList';
import AircraftDetails from './AircraftDetails';
import FollowPanel from './FollowPanel';
import {defaultFollowCamera} from '../data/follow';
import {track} from '../data/testHelpers';
import {filterTraffic} from '../data/trafficFilters';
afterEach(()=>{cleanup();vi.unstubAllGlobals()});
const now=1795183200;
function inbound(){
 const t=track([now]);
 Object.assign(t.latest,{mode:'live',callsign:'SIA214',lat:2,lon:103.9915,track_deg:180,route:{provider:'flyitalyadsb',callsign:'SIA214',origin:'YPPH',destination:'WSSS',origin_iata:'PER',destination_iata:'SIN',observed_count:7,last_seen_day:'2026-11-19',retrieved_at:now}});
 return t;
}
const props={selected:null,onSelect:()=>{},now,query:'',setQuery:()=>{},filter:'all' as const,setFilter:()=>{},onDemo:()=>{},unavailable:false};
const nearby = { view: 'nearby', filter: 'all', now } as const;
it.each(['SQ442', 'sq 442', 'SIA442', 'sia 442', '9v-sma', '76c9a1'])(
 'finds the broadcast callsign with %s', query=>{
  const aircraft=inbound();
  Object.assign(aircraft.latest,{callsign:'SIA442',registration:'9V-SMA',provider_id:'76c9a1',route:null});
  expect(filterTraffic([aircraft], { ...nearby, query })).toEqual([aircraft]);
 },
);
it('returns every exact passenger flight match without inferring aliases from suffixes or longer numbers',()=>{
 const tracks=['SIA442', 'SIA 442', 'SIA442A', 'SIA4421', 'XYZ442'].map((callsign,index)=>{
  const aircraft=track([now]);
  aircraft.id=`live-${index}`;
  Object.assign(aircraft.latest,{mode:'live',callsign});
  return aircraft;
 });
 expect(filterTraffic(tracks, { ...nearby, query: 'SQ442' }).map(t => t.latest.callsign)).toEqual(['SIA442', 'SIA 442']);
});
it('does not derive passenger flight numbers from simulated callsigns or registrations',()=>{
 const simulated=track([now]);
 simulated.latest.callsign='SIA442';
 const registered=inbound();
 Object.assign(registered.latest,{callsign:'SIA442',registration:'SIA-442',route:null});
 expect(filterTraffic([simulated, registered], { ...nearby, query: 'SQ442' })).toEqual([]);
});
it('uses route and course for likely views and retains uncertain aircraft in Nearby traffic',()=>{
 const arrival = inbound();
 const departure = inbound();
 Object.assign(departure.latest, {
  callsign: 'SIA215', track_deg: 0,
  route: { ...departure.latest.route, callsign: 'SIA215', origin: 'WSSS', destination: 'YPPH' },
 });
 const other = inbound();
 Object.assign(other.latest, { callsign: 'SIA700', route: null, ground: true });
 const tracks = [arrival, departure, other];
 expect(filterTraffic(tracks, { ...nearby, query: '' })).toEqual(tracks);
 expect(filterTraffic(tracks, { ...nearby, view: 'inbound', query: 'SQ214' })).toEqual([arrival]);
 expect(filterTraffic(tracks, { ...nearby, view: 'outbound', query: '' })).toEqual([departure]);
 expect(filterTraffic(tracks, { ...nearby, view: 'outbound', query: 'SQ214' })).toEqual([]);
 expect(filterTraffic(tracks, { ...nearby, filter: 'airborne', query: '' })).toEqual([arrival, departure]);
});
it('exposes the Changi traffic choices and official boards when compact flight filters are closed',()=>{
 const t = inbound();
 const onChange = vi.fn();
 const { rerender } = render(<TrafficList {...props} tracks={[t]} visibleTracks={[t]} mode='live' compact changiTraffic={{ view: 'nearby', onChange }} />);
 const group = within(screen.getByRole('group', { name: 'Changi traffic' }));
 expect(group.getByRole('button', { name: 'Nearby traffic', pressed: true })).toBeTruthy();
 expect(group.getByRole('button', { name: 'Likely arrivals', pressed: false })).toBeTruthy();
 fireEvent.click(group.getByRole('button', { name: 'Likely departures', pressed: false }));
 expect(onChange).toHaveBeenCalledWith('outbound');
 const boards = within(screen.getByRole('navigation', { name: 'Official Changi flight boards' }));
 expect(boards.getByRole('link', { name: 'Official Changi arrivals' }).closest('details')).toBeNull();
 expect(boards.getByRole('link', { name: 'Official Changi departures' }).closest('details')).toBeNull();
 expect(screen.getByText('Likely inbound')).toBeTruthy();
 expect(screen.getByText(/Usual route · PER → SIN/)).toBeTruthy();
 rerender(<TrafficList {...props} tracks={[t]} visibleTracks={[t]} mode='simulated' />);
 expect(screen.getByRole('button',{name:'Select SIA214'})).toBeTruthy();
 expect(screen.queryByRole('group', { name: 'Changi traffic' })).toBeNull();
 expect(screen.queryByText('Likely inbound')).toBeNull();
});
it('shows the usual route in foreign traffic without a Changi direction label',()=>{
 const t = inbound();
 render(<TrafficList {...props} tracks={[t]} visibleTracks={[t]} mode="live" regionName="Bario Airport" airportCodes="BBN · WBGZ" isChangi={false}/>);
 expect(screen.getByText('Usual route · PER → SIN')).toBeTruthy();
 expect(screen.queryByText(/Likely inbound|Likely outbound|Direction unknown/)).toBeNull();
});
it('explains historical evidence and links to official boards',()=>{
 render(<AircraftDetails track={inbound()} now={now} follow={false} onFollow={()=>{}} onClose={()=>{}} />);
 expect(screen.getByText(/Usual route · PER → SIN/)).toBeTruthy();
 expect(screen.getByText(/2026-11-19/)).toBeTruthy();
 expect(screen.getByText(/Today’s destination is unconfirmed/)).toBeTruthy();
 expect(screen.getByRole('link',{name:'Official Changi arrivals'}).getAttribute('href')).toBe('https://www.changiairport.com/en/fly/flight-information/arrivals.html');
 expect(screen.getByRole('link',{name:'Official Changi departures'})).toBeTruthy();
});
it.each([
 ['2026-11-20T15:58:00Z','20 November 2026'],
 ['2026-11-20T16:01:00Z','21 November 2026'],
])('searches Google with the flight number and Singapore date of the position at %s', (positionTime, date)=>{
 const t=inbound();
 const received=Date.parse('2026-11-20T16:02:00Z')/1000;
 t.latest.position_time=Date.parse(positionTime)/1000;
 t.latest.receipt_time=received;
 t.latest.route!.retrieved_at=received;
 render(<AircraftDetails track={t} now={received} follow={false} onFollow={()=>{}} onClose={()=>{}} />);
 const link=screen.getByRole('link',{name:'Check flight status on Google'});
 const url=new URL(link.getAttribute('href')!);
 expect(url.origin+url.pathname).toBe('https://www.google.com/search');
 expect(url.searchParams.get('q')).toBe(`SQ214 flight status ${date}`);
 expect(link.getAttribute('target')).toBe('_blank');
 expect(link.getAttribute('rel')).toBe('noreferrer');
 expect(screen.getByText(/Usual route · PER → SIN/)).toBeTruthy();
});
it.each([
 ['TGW658','TR658'],
 ['CEB809','5J809'],
 ['U2123','U2123'],
 ['N0123','N0123'],
 ['xYz012','xYz012'],
 ['SIA31A','SIA31A'],
])('uses %s for a flight status search without route history', (callsign, flightNumber)=>{
 const t=inbound();
 Object.assign(t.latest,{callsign,route:null,position_time:null});
 render(<AircraftDetails track={t} now={now} follow={false} isChangi={false} onFollow={()=>{}} onClose={()=>{}} />);
 const link=screen.getByRole('link',{name:'Check flight status on Google'});
 expect(new URL(link.getAttribute('href')!).searchParams.get('q')).toBe(`${flightNumber} flight status 20 November 2026`);
 expect(screen.getByText(/No recent matching route evidence/)).toBeTruthy();
});
it.each([
 {callsign:null},
 {callsign:'  '},
 {callsign:'9V-SGA'},
 {callsign:'N8123',registration:'N8123'},
 {callsign:'N12345',provider:'opensky',provider_id:'a061d9',registration:null},
 {callsign:'N1234Z',provider:'opensky',provider_id:'a061d3',registration:null},
 {callsign:'AB123C',provider_id:'ab123c'},
 {callsign:'HELIPAD'},
 {mode:'simulated'},
 {mode:'recorded'},
])('hides flight status search for %j', fields=>{
 const t=inbound();
 Object.assign(t.latest,fields);
 render(<AircraftDetails track={t} now={now} follow={false} onFollow={()=>{}} onClose={()=>{}} />);
 expect(screen.queryByRole('link',{name:'Check flight status on Google'})).toBeNull();
});
it('keeps an ambiguous airline code when matching route evidence is available',()=>{
 const t=inbound();
 Object.assign(t.latest,{callsign:'N8123',provider:'opensky',provider_id:'a061d9',registration:null});
 t.latest.route!.callsign='N8123';
 render(<AircraftDetails track={t} now={now} follow={false} onFollow={()=>{}} onClose={()=>{}} />);
 const link=screen.getByRole('link',{name:'Check flight status on Google'});
 expect(new URL(link.getAttribute('href')!).searchParams.get('q')).toBe('N8123 flight status 20 November 2026');
 expect(screen.getByText(/Usual route · PER → SIN/)).toBeTruthy();
});
it('keeps an ambiguous airline code when the reported registration is different',()=>{
 const t=inbound();
 Object.assign(t.latest,{callsign:'N8123',registration:'N12345',route:null});
 render(<AircraftDetails track={t} now={now} follow={false} onFollow={()=>{}} onClose={()=>{}} />);
 const link=screen.getByRole('link',{name:'Check flight status on Google'});
 expect(new URL(link.getAttribute('href')!).searchParams.get('q')).toBe('N8123 flight status 20 November 2026');
});
it('keeps foreign selected-aircraft details free of Changi inference and board links',()=>{
 render(<AircraftDetails track={inbound()} now={now} follow={false} isChangi={false} onFollow={()=>{}} onClose={()=>{}} />);
 expect(screen.queryByRole('link',{name:'Official Changi arrivals'})).toBeNull();
 expect(screen.queryByText('Likely inbound')).toBeNull();
 expect(screen.getByText(/Usual route · PER → SIN/)).toBeTruthy();
});
it('identifies the route in the follow view as usual and unconfirmed',()=>{
 vi.stubGlobal('ResizeObserver',class {observe(){} disconnect(){}});
 const t=inbound(), noop=()=>{};
 render(<FollowPanel track={t} tracks={[t]} now={now} mode="live" camera={defaultFollowCamera} style="day" trails
  onCamera={noop} onStyle={noop} onTrails={noop} onSelect={noop} onExit={noop} />);
 expect(screen.getByText('Usual route · Destination unconfirmed')).toBeTruthy();
});
