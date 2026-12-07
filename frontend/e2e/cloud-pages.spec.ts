import {expect,type Page} from '@playwright/test';
import fs from 'node:fs';
import {test} from './hostedFixtures';
import {mapTile} from './mapTile';
import type {Snapshot} from '../src/data/types';

const fixture: {frames: Snapshot[]} = JSON.parse(fs.readFileSync('../tests/fixtures/scenarios/changi-demo.json','utf8'));

test('Pages uses shared HTTP updates and keeps the selectable Cesium 3D view',async({page})=>{
  const frame=structuredClone(fixture.frames[0]);const now=Date.now()/1000;
  Object.assign(frame,{mode:'live',scenario_time:null,server_time:now});
  Object.assign(frame.status,{mode:'live',upstream_state:'healthy',collection_mode:'on_demand',movements:{day:new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Singapore',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now*1000)),airport:'WSSS',timezone:'Asia/Singapore',available:true,landings:3,takeoffs:2,first_observed_at:now-60,last_observed_at:now,observed_seconds:60,unmonitored_seconds:0},last_success:now});
  const track=frame.tracks[0];track.id='live:icao24:abc123';
  Object.assign(track.latest,{id:track.id,mode:'live',callsign:'CLOUD TEST',lat:1.36,lon:104,position_time:now,provider_time:now,receipt_time:now});
  track.history=[track.latest];frame.tracks=[track];
  const sockets:string[]=[];page.on('websocket',s=>sockets.push(s.url()));
  await page.route('**/api/aircraft',route=>route.fulfill({json:frame,
    headers:{'access-control-allow-origin':'*','x-response-time':String(now),'access-control-expose-headers':'X-Response-Time'}}));
  await page.goto('./');
  await expect(page.getByRole('button',{name:'Select CLOUD TEST'})).toBeVisible();
  await expect(page.getByRole('region',{name:'Changi daily movements'})).toHaveCount(0);
  await expect(page.getByText(/Counts are saved in the cloud/)).toHaveCount(0);
  await page.getByRole('button',{name:'3D',exact:true}).click();
  await expect(page.getByRole('button',{name:'2D',exact:true})).toBeVisible();
  await expect(page.locator('.cesium-widget canvas')).toBeVisible();
  await page.getByRole('button',{name:'Select CLOUD TEST'}).click();
  await expect(page.getByRole('region',{name:'Selected aircraft details'})).toBeVisible();
  expect(sockets).toEqual([]);
});

test('finds and selects live aircraft by passenger flight number', {tag: '@passenger-search'}, async ({page}) => {
  const frame = structuredClone(fixture.frames[0]);
  const now = Date.now() / 1000;
  const callsigns = ['SIA442', 'SIA443'];
  Object.assign(frame, {mode: 'live', scenario_time: null, server_time: now, tracks: frame.tracks.slice(0, callsigns.length)});
  Object.assign(frame.status, {mode: 'live', upstream_state: 'healthy', last_success: now});
  frame.tracks.forEach((track, index) => {
    track.id = `live:fixture:${track.latest.provider_id}`;
    Object.assign(track.latest, {id: track.id, mode: 'live', callsign: callsigns[index], position_time: now, provider_time: now, receipt_time: now});
    track.history = [track.latest];
  });
  await page.route('**/api/aircraft', route => route.fulfill({json: frame,
    headers: {'access-control-allow-origin': '*', 'x-response-time': String(now), 'access-control-expose-headers': 'X-Response-Time'}}));
  await page.route('**/api/journey/usual?callsign=SIA442', route => route.fulfill({
    json: {callsign: 'SIA442', origin: null, destination: null},
    headers: {'access-control-allow-origin': '*'},
  }));

  await page.goto('./');
  const traffic = page.getByRole('region', {name: 'Aircraft list'});
  const rows = traffic.getByRole('button', {name: /^Select /});
  await expect(rows).toHaveCount(2);

  const lookupRequests: string[] = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname.startsWith('/api/') && (url.pathname !== '/api/aircraft' || url.search)) {
      lookupRequests.push(url.href);
    }
  });
  const search = traffic.getByRole('textbox', {name: 'Search aircraft'});
  const result = traffic.getByRole('button', {name: 'Select SIA442', exact: true});
  for (const query of ['SIA442', 'sq 442', 'SQ442']) {
    await search.fill(query);
    await expect(rows).toHaveCount(1);
    await expect(result).toBeVisible();
  }
  expect(lookupRequests).toEqual([]);

  await result.click();
  const details = page.getByRole('region', {name: 'Selected aircraft details'});
  await expect(details.getByRole('heading', {name: 'SIA442', exact: true})).toBeVisible();
  await expect(details.getByRole('link', {name: 'Check flight status on Google'}))
    .toHaveAttribute('href', /^https:\/\/www\.google\.com\/search\?q=SQ442\+flight\+status\+/);
});


async function serveSharedAircraft(page: Page, address: string, readingAt: number) {
  let sequence = 0;
  await page.route('https://tilecache.rainviewer.com/v2/coverage/**',route => route.fulfill({contentType:'image/png',body:mapTile}));
  await page.route('**/api/journey/usual?callsign=MAS123',route => route.fulfill({
    json:{callsign:'MAS123',origin:null,destination:null},
    headers:{'access-control-allow-origin':'*'},
  }));
  await page.route('**/api/aircraft*', route => {
    const requestedRegion = new URL(route.request().url()).searchParams.get('region');
    const time = Date.now() / 1000;
    const frame = structuredClone(fixture.frames[0]);
    Object.assign(frame, {mode:'live', sequence:++sequence, scenario_time:null, server_time:time});
    Object.assign(frame.status, {mode:'live', upstream_state:'healthy', last_success:time, newest_position_time:readingAt});
    const [track] = frame.tracks;
    track.id = 'live:icao24:' + address;
    Object.assign(track.latest, {
      id:track.id, mode:'live', provider_id:address, callsign:'MAS123', registration:address === '750123' ? '9M-MAA' : '9M-MBB',
      lat:3.03, lon:101.64, ground:false, alt_baro_m:3500, alt_geom_m:3500, timestamp_quality:'derived', position_time:readingAt, provider_time:readingAt, receipt_time:readingAt,
    });
    track.history = [track.latest];
    frame.tracks = requestedRegion === 'my-wmkk' ? [track] : [];
    return route.fulfill({json:frame,
      headers:{'access-control-allow-origin':'*','x-response-time':String(time),'access-control-expose-headers':'X-Response-Time'}});
  });
}

test('a shared link selects the same aircraft in a fresh browser', {tag:'@share-aircraft'}, async ({page,browser,baseURL}) => {
  const readingAt = Date.now() / 1000 - 5;
  await serveSharedAircraft(page,'750123',readingAt);
  await page.addInitScript(() => Object.defineProperty(navigator,'share',{value:undefined}));
  await page.goto('./');
  await page.getByLabel('Airspace region',{exact:true}).selectOption('malaysia');
  await page.keyboard.press('Escape');
  const row = page.getByRole('button',{name:'Select MAS123',exact:true});
  await row.click();
  const senderDetails = page.getByRole('region',{name:'Selected aircraft details'});
  const share = senderDetails.getByRole('button',{name:'Share this aircraft',exact:true});
  await expect(share).toBeVisible();
  await share.click();
  const link = await page.getByRole('textbox',{name:'Aircraft link',exact:true}).inputValue();
  expect(new URL(link).pathname).toBe('/sg-real-time-flights/');
  await page.context().grantPermissions(['clipboard-read','clipboard-write'],{origin:new URL(link).origin});
  await senderDetails.getByRole('button',{name:'Copy link',exact:true}).click();
  await expect(senderDetails.getByText('Link copied.',{exact:true})).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);

  const otherBrowser = await browser.newContext({baseURL,viewport:{width:1440,height:900},serviceWorkers:'block'});
  try {
    await otherBrowser.route('https://tile.openstreetmap.org/**',route => route.fulfill({contentType:'image/png',body:mapTile}));
    await otherBrowser.route('https://tiles.maps.eox.at/**',route => route.fulfill({contentType:'image/png',body:mapTile}));
    await otherBrowser.route('https://fonts.googleapis.com/**',route => route.fulfill({contentType:'text/css',body:''}));
    const recipient = await otherBrowser.newPage();
    await serveSharedAircraft(recipient,'750123',readingAt);
    await recipient.clock.setFixedTime(new Date(Date.now() - 30_000));
    await recipient.goto(link);
    const details = recipient.getByRole('region',{name:'Selected aircraft details'});
    await expect(details.getByRole('heading',{name:'MAS123',exact:true})).toBeVisible();
    await expect(details.getByText('9M-MAA',{exact:false}).first()).toBeVisible();
    await expect(recipient.getByLabel('Airspace region',{exact:true})).toHaveValue('malaysia');
    await expect(recipient.getByRole('button',{name:'Select MAS123',exact:true})).toHaveClass(/\bselected\b/);
    await expect(recipient.locator('.cesium-widget canvas')).toBeVisible();
    await recipient.close();

    const reusedCallsign = await otherBrowser.newPage();
    await serveSharedAircraft(reusedCallsign,'750456',readingAt);
    await reusedCallsign.goto(link);
    const recovery = reusedCallsign.getByRole('button',{name:'View current traffic',exact:true});
    await expect(recovery).toBeVisible();
    await expect(reusedCallsign.getByText('This aircraft is no longer in view.',{exact:true})).toBeVisible();
    await expect(reusedCallsign.getByRole('region',{name:'Selected aircraft details'})).toHaveCount(0);
    await recovery.click();
    await expect(reusedCallsign.getByRole('button',{name:'Select MAS123',exact:true})).toBeVisible();
    expect(new URL(reusedCallsign.url()).hash).toBe('');
    await reusedCallsign.close();

    const expired = await otherBrowser.newPage();
    await serveSharedAircraft(expired,'750123',readingAt);
    const expiredLink = new URL(link);
    const sharedObservation = new URLSearchParams(expiredLink.hash.slice(1));
    sharedObservation.set('at',String(Math.floor((readingAt - 901) * 1000)));
    expiredLink.hash = sharedObservation.toString();
    await expired.goto(expiredLink.href);
    await expect(expired.getByText(/link has expired/i)).toBeVisible();
    await expect(expired.getByRole('button',{name:'View current traffic',exact:true})).toBeVisible();
    await expect(expired.getByRole('region',{name:'Selected aircraft details'})).toHaveCount(0);
  } finally {
    await otherBrowser.close();
  }
});


const changiTraffic = [
  {callsign:'TGW457', hex:'76b101', lat:2.95, course:180, origin:'WMKK', destination:'WSSS', ground:false},
  {callsign:'MAS602', hex:'750102', lat:2.55, course:0, origin:'WSSS', destination:'WMKK', ground:false},
  {callsign:'APG514', hex:'8a0103', lat:0.41, course:180, origin:'WMKK', destination:'WIII', ground:false},
  {callsign:'SIA402', hex:'76c104', lat:1.38, course:0, origin:'WSSS', destination:'OMDB', ground:true},
] as const;
type ChangiFlight = typeof changiTraffic[number];
const aircraftId = (flight: ChangiFlight) => 'live:icao24:' + flight.hex;

async function serveChangiTraffic(page: Page) {
  const at = Date.now() / 1000;
  await page.clock.setFixedTime(new Date(at * 1000));
  await page.addInitScript(() => {
    window.__changiBenchmark = {frames:[], ready:false, failed:false, lastRender:0, aircraftCount:0, visibleCount:0, visibleAircraftIds:[]};
  });
  const frame = structuredClone(fixture.frames[0]);
  Object.assign(frame,{mode:'live', scenario_time:null, server_time:at});
  Object.assign(frame.status,{mode:'live', upstream_state:'healthy', last_success:at, newest_position_time:at - 3});
  frame.tracks = changiTraffic.map(flight => {
    const track = structuredClone(fixture.frames[0].tracks[0]);
    track.id = aircraftId(flight);
    Object.assign(track.latest,{
      id:track.id, mode:'live', provider:'flyitalyadsb', provider_id:flight.hex, callsign:flight.callsign,
      lat:flight.lat, lon:103.9915, track_deg:flight.course, ground:flight.ground, speed_mps:flight.ground ? 12 : 130,
      alt_baro_m:flight.ground ? 0 : 3000, alt_geom_m:flight.ground ? 0 : 3000,
      position_time:at - 3, provider_time:at - 3, receipt_time:at - 3,
      route:{provider:'flyitalyadsb',callsign:flight.callsign,origin:flight.origin,destination:flight.destination,
        origin_iata:null,destination_iata:null,observed_count:3,
        last_seen_day:new Date((at - 86400) * 1000).toISOString().slice(0,10),retrieved_at:at - 4},
    });
    track.history = [track.latest];
    return track;
  });
  await page.route('**/api/aircraft',route => route.fulfill({json:frame,
    headers:{'access-control-allow-origin':'*','x-response-time':String(at),'access-control-expose-headers':'X-Response-Time'}}));
  await page.route('**/api/journey?*',route => route.fulfill({status:503,json:{},headers:{'access-control-allow-origin':'*'}}));
}

for (const form of ['desktop','phone'] as const) {
  const phone = form === 'phone';
  test.describe(`Changi traffic on ${form}`, () => {
    test.use({viewport:phone ? {width:390,height:844} : {width:1440,height:900},hasTouch:phone,isMobile:phone,reducedMotion:'reduce'});
    test('keeps map aircraft aligned with the selected traffic view', {tag:'@changi-traffic'}, async ({page},testInfo) => {
      await serveChangiTraffic(page);
      await page.goto('./');
      const sidebar = page.getByRole('region',{name:'Aircraft list'});
      const panelTraffic = page.getByRole('group',{name:'Map panels'}).getByRole('button',{name:'Traffic',exact:true});
      const click = (element: ReturnType<Page['getByRole']>) => phone ? element.tap() : element.click();
      if (!(await sidebar.isVisible())) await click(panelTraffic);
      const tab = (name: string) => sidebar.getByRole('group',{name:'Changi traffic'}).getByRole('button',{name,exact:true});
      const rows = sidebar.getByRole('button',{name:/^Select /});
      const arrives = sidebar.getByRole('link',{name:'Official Changi arrivals'});
      const departs = sidebar.getByRole('link',{name:'Official Changi departures'});
      const [inbound,outbound,overflight] = changiTraffic;

      async function expectSameFlights(flights: readonly ChangiFlight[]) {
        await expect(rows).toHaveCount(flights.length);
        for (const flight of flights) {
          await expect(sidebar.getByRole('button',{name:'Select '+flight.callsign,exact:true})).toBeVisible();
        }
        await expect.poll(() => page.evaluate(() => {
          const map = window.__changiBenchmark;
          return { count:map?.aircraftCount, ids:map?.visibleAircraftIds?.toSorted() };
        }), {timeout:20000}).toEqual({count:flights.length,ids:flights.map(aircraftId).sort()});
      }

      await expect(tab('Nearby traffic')).toHaveAttribute('aria-pressed','true');
      await expect(arrives).toBeVisible();
      await expect(arrives).toHaveAttribute('href','https://www.changiairport.com/en/fly/flight-information/arrivals.html');
      await expect(departs).toBeVisible();
      await expect(departs).toHaveAttribute('href','https://www.changiairport.com/en/fly/flight-information/departures.html');
      await expectSameFlights(changiTraffic);

      await click(tab('Likely arrivals'));
      await expect(tab('Likely arrivals')).toHaveAttribute('aria-pressed','true');
      await expectSameFlights([inbound]);

      await click(tab('Likely departures'));
      await expect(tab('Likely departures')).toHaveAttribute('aria-pressed','true');
      await expectSameFlights([outbound]);
      const image = testInfo.outputPath(`changi-traffic-${form}.png`);
      await page.screenshot({path:image});
      await testInfo.attach(`changi-traffic-${form}`,{path:image,contentType:'image/png'});
      const selected = page.getByRole('region',{name:'Selected aircraft details'});
      await click(sidebar.getByRole('button',{name:'Select '+outbound.callsign,exact:true}));
      await expect(selected.getByRole('heading',{name:outbound.callsign,exact:true})).toBeVisible();
      if (!(await sidebar.isVisible())) await click(panelTraffic);
      await click(tab('Likely arrivals'));
      await expectSameFlights([inbound]);
      await expect(selected).toHaveCount(0);

      await click(tab('Nearby traffic'));
      await expectSameFlights(changiTraffic);
      const search = sidebar.getByRole('textbox',{name:'Search aircraft'});
      await search.fill(overflight.callsign);
      await expectSameFlights([overflight]);
      await search.clear();
      const airborne = sidebar.getByRole('button',{name:'Airborne',exact:true});
      if (!(await airborne.isVisible())) await click(sidebar.getByText('Flight filters',{exact:true}));
      await click(airborne);
      await expectSameFlights([inbound,outbound,overflight]);
    });
  });
}
