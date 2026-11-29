import {expect} from '@playwright/test';
import fs from 'node:fs';
import {test} from './hostedFixtures';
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
