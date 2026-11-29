import {test,expect,type Page} from '@playwright/test';
import type {Snapshot} from '../src/data/types';
for(const mobile of [false,true])test(`immersive follow works ${mobile?'on mobile':'on desktop'} without a pin`,async({page})=>{
 if(mobile)await page.setViewportSize({width:390,height:844});
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('./');await page.getByRole('button',{name:'Demo',exact:true}).click();
 if(mobile)await page.getByRole('group',{name:'Map panels'}).getByRole('button',{name:'Traffic',exact:true}).click();
 await page.getByRole('button',{name:'Select SYN 101',exact:true}).click();
 await page.getByRole('button',{name:'Follow aircraft',exact:true}).click();
 const panel=page.getByRole('region',{name:'3D aircraft follow'});await expect(panel).toBeVisible();
 await expect(page.getByRole('region',{name:'Selected aircraft details'})).toHaveCount(0);
 await expect(panel.getByText('SIMULATED / RECORDED · NOT LIVE')).toBeVisible();
 await panel.getByText('View controls',{exact:true}).click();
 await page.getByLabel('Follow orbit',{exact:true}).fill('120');
 await page.getByLabel('Follow distance',{exact:true}).fill('400');
 await panel.getByRole('button',{name:'Reset behind aircraft'}).click();
 await expect(page.getByLabel('Follow orbit',{exact:true})).toHaveValue('0');
 await expect(page.getByLabel('Follow distance',{exact:true})).toHaveValue('180');
 await page.getByLabel('Follow map style').selectOption('day');
 await panel.getByText('View controls',{exact:true}).click();
 await page.screenshot({path:`/tmp/changi-follow-${mobile?'mobile':'desktop'}.jpg`});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.getByRole('button',{name:'Exit aircraft follow'}).click();
 await expect(panel).toHaveCount(0);await expect(page.getByRole('button',{name:'Follow aircraft',exact:true})).toBeVisible();
 expect(errors).toEqual([]);
});

test('regional follow falls back from satellite, pauses stale data and exits when lost',async({page})=>{
 await page.setViewportSize({width:1024,height:900});
 const fs=await import('node:fs');
 const fixture=JSON.parse(fs.readFileSync('../tests/fixtures/scenarios/changi-demo.json','utf8'));
 const now=Date.now()/1000;
 await page.clock.install({time:new Date(now*1000)});
 const requests:string[]=[];
 await page.route('https://sg-changi-feed-test.vercel.app/api/aircraft*',route=>{
  const foreign=new URL(route.request().url()).searchParams.get('region')==='london';
  requests.push(foreign?'london':'singapore');
  const frame=structuredClone(fixture.frames[0]);
  Object.assign(frame,{mode:'live',scenario_time:null,server_time:now,epoch:foreign?'london':'singapore'});
  Object.assign(frame.status,{mode:'live',upstream_state:'healthy',collection_mode:'on_demand',movements:null,last_success:now});
  const t=frame.tracks[0];t.id='live:icao24:abc123';
  Object.assign(t.latest,{id:t.id,mode:'live',callsign:foreign?'LONDON TEST':'SG TEST',lat:foreign?51.5:1.36,lon:foreign?-0.4:104,ground:false,alt_geom_m:12500,position_time:now,provider_time:now,receipt_time:now});
  t.history=[t.latest];frame.tracks=[t];
  return route.fulfill({json:frame,headers:{'access-control-allow-origin':'*'}});
 });
 await page.route('https://tiles.maps.eox.at/**',r=>r.abort());
 await page.goto('./');
 await expect(page.getByRole('button',{name:'Select SG TEST'})).toBeVisible();
 await page.getByLabel('Map region',{exact:true}).selectOption('london');
 await expect(page.getByRole('button',{name:'Select LONDON TEST'})).toBeVisible();
 await expect(page.getByRole('button',{name:'Select SG TEST'})).toHaveCount(0);
 await expect(page.getByLabel('Detected landings')).toHaveCount(0);
 await page.getByRole('button',{name:'Select LONDON TEST'}).click();
 await page.getByRole('button',{name:'Follow aircraft',exact:true}).click();
 const panel=page.getByRole('region',{name:'3D aircraft follow'});
 await expect(panel).toBeVisible();
 await expect(page.getByText('Satellite imagery unavailable; showing the day map.')).toBeVisible();
 await page.clock.fastForward(21000);
 await expect(panel.getByText(/View paused/)).toBeVisible();
 await page.clock.fastForward(101000);
 await expect(panel).toHaveCount(0);
 expect(requests).toContain('london');
});

for (const mobile of [false, true]) test(`follows and picks the rendered A320-200 on ${mobile ? 'mobile' : 'desktop'}`, async ({page}, testInfo) => {
  if (mobile) await page.setViewportSize({width: 390, height: 844});
  let receivedModel = false;
  page.on('response', response => {
    if (response.url().endsWith('/models/airbus-a320-200.glb') &&
        response.request().resourceType() === 'xhr' && response.ok()) receivedModel = true;
  });
  await page.goto('./');
  await page.getByRole('button', {name: 'Demo', exact: true}).click();
  await page.getByRole('button', {name: 'Pause playback'}).click();
  if (mobile) await page.getByRole('group', {name: 'Map panels'}).getByRole('button', {name: 'Traffic', exact: true}).click();
  await page.getByRole('button', {name: 'Select SYN 103', exact: true}).click();
  const details = page.getByRole('region', {name: 'Selected aircraft details'});
  const panel = page.getByRole('region', {name: '3D aircraft follow'});
  const canvas = page.locator('.cesium-widget canvas');
  for (const view of ['chase', 'quarter']) {
    await details.getByRole('button', {name: 'Follow aircraft'}).click();
    await expect(panel.locator('.follow-identity').getByText(/Airbus A320-200/)).toBeVisible();
    await expect.poll(() => receivedModel).toBe(true);
    const controls = panel.getByText('View controls', {exact: true});
    await controls.click();
    await expect(panel.getByText(/Model by Airbus5717 · CC BY-NC 4.0/)).toBeVisible();
    if (view === 'quarter') {
      await panel.getByLabel('Follow orbit', {exact: true}).fill('125');
      await panel.getByLabel('Follow elevation', {exact: true}).fill('15');
      await panel.getByLabel('Follow distance', {exact: true}).fill('110');
    } else {
      await expect(panel.getByLabel('Follow distance', {exact: true})).toHaveValue('180');
    }
    await controls.click();
    const path = testInfo.outputPath('a320-' + view + '.png');
    await expect(async () => {
      await page.screenshot({path});
      await canvas.click();
      await expect(details.getByRole('heading', {name: 'SYN 103'})).toBeVisible({timeout: 750});
    }).toPass({timeout: 12_000});
    await expect(page.getByText(/using the generic model|showing position markers/i)).toHaveCount(0);
    await testInfo.attach('a320-' + view, {path, contentType: 'image/png'});
  }
});

test('follows a light plane and a widebody with the Sketchfab representative model', async ({page}, testInfo) => {
  await page.route('**/data/changi-demo.json', async route => {
    const response = await route.fetch();
    const fixture = await response.json() as {frames: Snapshot[]};
    for (const frame of fixture.frames) {
      const track = frame.tracks.find(t => t.latest.callsign === 'SYN 102')!;
      for (const observation of [track.latest, ...track.history]) observation.aircraft_type = 'C172';
    }
    await route.fulfill({response, json: fixture});
  });
  const renderedModels = new Set<string>();
  page.on('response', response => {
    if (response.ok() && response.url().endsWith('.glb') && response.request().resourceType() === 'xhr')
      renderedModels.add(new URL(response.url()).pathname.split('/').pop()!);
  });
  await page.goto('./');
  await page.getByRole('button', {name: 'Demo', exact: true}).click();
  await page.getByRole('button', {name: 'Pause playback'}).click();
  await page.getByRole('button', {name: 'Select SYN 102', exact: true}).click();
  await page.getByRole('button', {name: 'Follow aircraft', exact: true}).click();
  const panel = page.getByRole('region', {name: '3D aircraft follow'});
  const controls = panel.getByText('View controls', {exact: true});
  await expect(panel.getByText(/C172 · A320 stand-in when available/)).toBeVisible();
  await controls.click();
  await expect(panel.getByText(/Model by Airbus5717/)).toBeVisible();
  await panel.getByLabel('Follow orbit', {exact:true}).fill('125');
  await panel.getByLabel('Follow elevation', {exact:true}).fill('15');
  await panel.getByLabel('Follow distance', {exact:true}).fill('110');
  await controls.click();
  const path = testInfo.outputPath('representative-C172.png');
  await expect(async () => {
    await page.screenshot({path});
    await page.locator('.cesium-widget canvas').click();
    await expect(page.getByRole('region', {name: 'Selected aircraft details'}).getByRole('heading', {name:'SYN 102'})).toBeVisible({timeout:750});
  }).toPass({timeout:12000});
  expect([...renderedModels]).toEqual(['airbus-a320-200.glb']);
  await testInfo.attach('Representative A320 for C172', {path, contentType:'image/png'});
  await page.getByRole('button', {name: 'Follow aircraft', exact:true}).click();
  await controls.click();
  await panel.getByLabel('Follow another aircraft').selectOption({label:'SYN 104'});
  await expect(panel.getByText(/Boeing 777-300ER · A320 stand-in when available/)).toBeVisible();
  await expect(panel.getByText(/Model by Airbus5717/)).toBeVisible();
});

for(const genericFails of [false,true])test(`recovers from actual model request failure with ${genericFails?'a position marker':'a generic model'}`,async({page})=>{
 const requests=new Map<string,number>();
 await page.route('**/models/*.glb',async route=>{
  const file=new URL(route.request().url()).pathname.split('/').at(-1)!;
  const count=(requests.get(file)??0)+1;requests.set(file,count);
  if(count>1&&(file==='airbus-a320-200.glb'||(genericFails&&file==='generic-aircraft.glb')))return route.abort();
  return route.continue();
 });
 await page.goto('./');await page.getByRole('button',{name:'Demo',exact:true}).click();
 await page.getByRole('button',{name:'Pause playback'}).click();
 await page.getByRole('button',{name:'Select SYN 101',exact:true}).click();
 await page.getByRole('button',{name:'Follow aircraft',exact:true}).click();
 await expect(page.getByText(genericFails?'Aircraft model unavailable; showing position markers.':'A320 model unavailable; using the generic model.')).toBeVisible({timeout:20000});
 await expect.poll(()=>requests.get('generic-aircraft.glb')??0).toBeGreaterThan(1);
 const panel = page.getByRole('region',{name:'3D aircraft follow'});
 await expect(panel.getByText(/A320 stand-in when available/)).toBeVisible();
 await page.screenshot({path:`/tmp/follow-recovered-${genericFails?'marker':'generic'}.jpg`});
});

async function dragCanvas(page: Page, touch: boolean) {
  const canvas = page.locator('.cesium-widget canvas');
  await expect(canvas).toBeVisible();
  const box = (await canvas.boundingBox())!;
  const x = Math.round(box.x + box.width * 0.26);
  const y = Math.round(box.y + box.height * 0.45);
  const dx = Math.round(Math.min(160, box.width * 0.4));
  if (touch) {
    const session = await page.context().newCDPSession(page);
    await session.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x, y}]});
    await session.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [{x: x + dx, y: y + 26}]});
    await session.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    await session.detach();
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + 26, {steps: 6});
    await page.mouse.up();
  }
}

async function renderedCamera(page: Page) {
  const offset = await page.evaluate(() => window.__changiBenchmark?.followOffset);
  if (!offset) throw new Error('Missing rendered follow camera sample');
  const {east, north, up} = offset;
  return {
    bearing: (Math.atan2(east, north) * 180 / Math.PI + 360) % 360,
    elevation: Math.atan2(up, Math.hypot(east, north)) * 180 / Math.PI,
    distance: Math.hypot(east, north, up),
  };
}

for (const input of ['mouse', 'touch'] as const) {
  test.describe(input + ' follow orbit', () => {
    const touch = input === 'touch';
    test.use({hasTouch: touch, viewport: touch ? {width: 390, height: 844} : {width: 1280, height: 800}});

    test('keeps the dragged view through a 90-degree turn', async ({page}, testInfo) => {
      await page.addInitScript(() => {
        window.__changiBenchmark = {frames: [], ready: false, failed: false, lastRender: 0, aircraftCount: 0, visibleCount: 0};
      });
      await page.route('**/data/changi-demo.json', async route => {
        const response = await route.fetch();
        const fixture = await response.json() as {frames: Snapshot[]};
        const start = fixture.frames[0].scenario_time!;
        for (const frame of fixture.frames) {
          const plane = frame.tracks.find(t => t.latest.callsign === 'SYN 101')!;
          for (const sample of [plane.latest, ...plane.history]) {
            const elapsed = sample.position_time! - start;
            const firstTurn = Math.max(0, Math.min(45, (elapsed - 60) * 9));
            const secondTurn = Math.max(0, Math.min(45, (elapsed - 120) * 9));
            sample.heading_deg = firstTurn + secondTurn;
          }
        }
        await route.fulfill({json: fixture});
      });
      await page.clock.install();
      await page.goto('./');
      await page.getByRole('button', {name: 'Demo', exact: true}).click();
      if (touch) await page.getByRole('group', {name: 'Map panels'}).getByRole('button', {name: 'Traffic', exact: true}).click();
      await page.getByRole('button', {name: 'Select SYN 101', exact: true}).click();
      await page.getByRole('button', {name: 'Follow aircraft', exact: true}).click();
      const panel = page.getByRole('region', {name: '3D aircraft follow'});
      await expect(panel.getByRole('heading', {name: 'SYN 101'})).toBeVisible();
      const heading = panel.locator('.follow-measures > div').filter({hasText: 'Heading'}).locator('strong');
      await expect(heading).toHaveText('0°');
      await dragCanvas(page, touch);

      const orbit = panel.getByLabel('Follow orbit', {exact: true});
      const elevation = panel.getByLabel('Follow elevation', {exact: true});
      await expect.poll(async () => Math.abs(Number(await orbit.inputValue()))).toBeGreaterThan(20);
      const chosen = Number(await orbit.inputValue());
      const tilt = Number(await elevation.inputValue());
      expect(tilt).not.toBe(10);
      const samples = [];
      for (const course of [0, 45, 90]) {
        if (course === 45) await page.clock.fastForward(80_000);
        if (course === 90) await page.clock.fastForward(60_000);
        await expect(heading).toHaveText(course + '°');
        await expect(orbit).toHaveValue(String(chosen));
        await expect(elevation).toHaveValue(String(tilt));
        const expectedBearing = (course + 180 + chosen + 360) % 360;
        await expect.poll(async () => {
          const {bearing} = await renderedCamera(page);
          return Math.abs(((bearing - expectedBearing + 540) % 360) - 180);
        }).toBeLessThan(0.25);
        const camera = await renderedCamera(page);
        expect(camera.distance).toBeCloseTo(180, 0);
        expect(camera.elevation).toBeCloseTo(tilt, 1);
        await expect(panel.getByRole('heading', {name: 'SYN 101'})).toBeVisible();
        samples.push({heading: course, orbit: chosen, ...camera});
        if (course === 45) continue;
        const name = input + (course === 0 ? '-before-turn' : '-after-turn');
        const path = testInfo.outputPath(name + '.png');
        await page.screenshot({path});
        await testInfo.attach(name, {path, contentType: 'image/png'});
      }
      await testInfo.attach('rendered-camera.json', {body: JSON.stringify(samples, null, 2), contentType: 'application/json'});

      const controls = panel.getByText('View controls', {exact: true});
      await controls.click();
      await orbit.fill('170');
      await elevation.fill('58');
      await controls.click();
      await dragCanvas(page, touch);
      await expect(orbit).toHaveValue(String(170 + chosen - 360));
      await expect(elevation).toHaveValue('60');
    });
  });
}
