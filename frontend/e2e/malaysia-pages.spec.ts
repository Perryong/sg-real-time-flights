import { expect, type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import airports from "../../data/malaysia/airports.json" with { type: "json" };
import windAreas from "../../data/malaysia/wind-areas.json" with { type: "json" };
import { stubMapTiles } from "./mapTile";
import { test } from "./hostedFixtures";

const demo = JSON.parse(readFileSync("../tests/fixtures/scenarios/changi-demo.json", "utf8"));
const bario = airports.find(airport => airport.icao === "WBGZ")!;
const klia = airports.find(airport => airport.icao === "WMKK")!;
const kluang = airports.find(airport => airport.icao === "WMAP")!;
const senai = airports.find(airport => airport.icao === "WMKJ")!;
const latestFrameAt = Math.floor(Date.now() / 600_000) * 600;
const firstFrameAt = latestFrameAt - 40 * 60;
const middleFrameAt = latestFrameAt - 20 * 60;
const tileHost = "https://tilecache.rainviewer.com";
const mssImage = "https://dgs-backend-app-assets-production.s3.ap-southeast-1.amazonaws.com/test.png";
const expectMap = expect.configure({ timeout: 20_000 });

async function serveRegions(page: Page, {
  senaiCallsign = (): string | null => null,
  delayedWind,
}: { senaiCallsign?: () => string | null; delayedWind?: { region: string; ready: Promise<void> } } = {}) {
  const weatherRequests: string[] = [];
  let sequence = 0;
  await stubMapTiles(page);
  await page.addInitScript(() => {
    window.__changiBenchmark = { frames: [], ready: false, failed: false, lastRender: 0, aircraftCount: 0, visibleCount: 0 };
  });
  await page.route("**/api/journey**", route => route.fulfill({ json: { journey: null } }));
  await page.route("**/api/aircraft*", route => {
    const region = new URL(route.request().url()).searchParams.get("region");
    const at = Date.now() / 1000;
    const frame = structuredClone(demo.frames[0]);
    Object.assign(frame, { mode: "live", sequence: ++sequence, scenario_time: null, server_time: at });
    Object.assign(frame.status, { mode: "live", upstream_state: "healthy", movements: null, last_success: at });
    const track = frame.tracks[0];
    const airport = region === "my-wmkj" ? senai : klia;
    const callsign = region === "my-wmkj" ? senaiCallsign() : region === "my-wmkk" ? "TEST 034" : null;
    frame.status.newest_position_time = callsign ? at : null;
    track.id = "live:icao24:abc123";
    Object.assign(track.latest, {
      id: track.id, mode: "live", callsign, ground: false,
      lat: airport.lat + 0.1, lon: airport.lon, alt_geom_m: 2500, position_time: at, provider_time: at, receipt_time: at,
    });
    track.history = [track.latest];
    frame.tracks = callsign ? [track] : [];
    return route.fulfill({ json: frame });
  });
  await page.route("**/api/weather?*", async route => {
    const params = new URL(route.request().url()).searchParams;
    const layer = params.get("layer");
    const region = params.get("region") ?? "singapore";
    weatherRequests.push(region + "/" + layer);
    const observed = Math.floor(Date.now() / 1000);
    const airport = region === "my-wbgz" ? bario : klia;
    const core = { layer, region, state: "fresh", observed_at: observed, fetched_at: observed, retry_after: 900, message: null };
    if (layer === "radar_wide" && region === "singapore") {
      return route.fulfill({ json: { ...core, range_km: 480, radar: {
        url: mssImage, west: 99.638609, south: -2.967382, east: 108.290871, north: 5.657912,
        observed_at: observed, expires_at: observed + 3600,
      } } });
    }
    if (layer === "changi_rainfall" && region === "singapore") {
      return route.fulfill({ json: { ...core, observed_at: observed - 300, rainfall_mm: 0 } });
    }
    if (layer === "wind_regional") {
      if (region === delayedWind?.region) await delayedWind.ready;
      const area = windAreas.find(area => area.id === region);
      return route.fulfill({ json: { ...core, kind: "model", source: "Open-Meteo", height_m: 10,
        coverage_km: area?.radius ?? 200,
        points: area ? modelPoints(area, 6) : [{ id: "wind-test", lat: airport.lat, lon: airport.lon, speed_mps: 5, from_deg: 90 }],
      } });
    }
    if (layer !== "changi_outlook" || region === "singapore") return route.fulfill({ status: 503, json: {} });
    const day = Math.floor((observed + 8 * 3600) / 86400);
    return route.fulfill({ json: {
      ...core, state: "stale", observed_at: observed - 2100, source: "Open-Meteo",
      location: { name: airport.name, lat: airport.lat, lon: airport.lon },
      current: { humidity_pct: 82, pressure_msl_hpa: 1008 },
      daily: [1,2,3,4,5].map(i => ({
        date: new Date((day + i) * 86400000).toISOString().slice(0, 10), weather_code: 3, low_c: 23, high_c: 30,
      })),
    } });
  });
  return weatherRequests;
}

async function serveRainViewer(page: Page, {
  kluangReady = Promise.resolve(),
  failure,
}: { kluangReady?: Promise<void>; failure?: "manifest" | "image" } = {}) {
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 512;
    const context = canvas.getContext("2d")!;
    const exportImage = () => canvas.toDataURL("image/png").split(",")[1];
    const dry = exportImage();
    context.fillStyle = "#ff00ff";
    context.fillRect(252, 252, 8, 8);
    const rain = exportImage();
    context.clearRect(0, 0, 512, 512);
    context.fillStyle = "#000";
    context.fillRect(414, 418, 5, 5);
    context.fillRect(481, 398, 5, 5);
    return { dry, rain, outside: exportImage() };
  });
  const headers = { "access-control-allow-origin": "*" };
  const images = {
    dry: Buffer.from(png.dry, "base64"), rain: Buffer.from(png.rain, "base64"), outside: Buffer.from(png.outside, "base64"),
  };
  await page.route("https://api.rainviewer.com/public/weather-maps.json", route => {
    if (failure === "manifest") return route.fulfill({ status: 503, headers });
    const past = [
      { time: latestFrameAt, path: "/v2/radar/recent" },
      { time: latestFrameAt - 70 * 60, path: "/v2/radar/expired" },
      { time: firstFrameAt, path: "/v2/radar/first" },
      { time: firstFrameAt + 10 * 60, path: "/v2/radar/missing" },
      { time: middleFrameAt, path: "/v2/radar/middle" },
    ];
    return route.fulfill({ headers, json: { version: "2.0", generated: Math.floor(Date.now() / 1000), host: tileHost, radar: { past } } });
  });
  await page.route(`${tileHost}/v2/coverage/0/512/7/**`, route => {
    const [, x, y] = new URL(route.request().url()).pathname.match(/\/7\/(\d+)\/(\d+)\//) ?? [];
    const containsBothCoverageGaps = x === "104" && y === "62";
    const body = containsBothCoverageGaps ? images.outside : images.dry;
    return route.fulfill({ contentType: "image/png", headers, body });
  });
  await page.route(`${tileHost}/v2/radar/**`, async route => {
    if (failure === "image") return route.fulfill({ status: 503, headers });
    const path = new URL(route.request().url()).pathname;
    if (path.startsWith("/v2/radar/missing/")) return route.fulfill({ status: 404, headers });
    const [, lat, lon] = path.match(/\/512\/6\/([\d.]+)\/([\d.]+)\//) ?? [];
    if (Number(lat) === kluang.lat && Number(lon) === kluang.lon) {
      await kluangReady;
      return route.fulfill({ contentType: "image/png", headers, body: images.dry });
    }
    if (Number(lat) === bario.lat && Number(lon) === bario.lon) {
      return route.fulfill({ contentType: "image/png", headers, body: images.dry });
    }
    if (Number(lat) === senai.lat && Number(lon) === senai.lon) {
      return route.fulfill({ contentType: "image/png", headers, body: images.rain });
    }
    return route.fulfill({ status: 404, headers });
  });
  await page.route(mssImage, route => route.fulfill({ contentType: "image/png", headers, body: images.dry }));
}

function malaysiaTime(at: number) {
  return `${new Date((at + 8 * 3600) * 1000).toISOString().slice(11, 16)} MYT`;
}

async function chooseAirport(page: Page, code: string) {
  const search = page.getByRole("searchbox", { name: "Find Malaysia airport" });
  if (!(await search.isVisible())) await page.getByRole("button", { name: /Choose Malaysia airport/ }).click();
  await search.fill(code);
  await page.getByRole("button", { name: new RegExp(`\\b${code}\\b`) }).click();
}

async function expectCredit(credit: Locator) {
  await expect(credit).toHaveAttribute("href", /https:\/\/(www\.)?rainviewer\.com\/?$/);
  await expect(credit).toBeInViewport();
  await credit.click({ trial: true });
}

async function mapEcho(page: Page, path?: string) {
  const png = await page.screenshot({ scale: "css", path });
  return page.evaluate(async png => {
    const bytes = Uint8Array.from(atob(png), character => character.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    const { data, width } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    const map = document.querySelector(".cesium-widget canvas")!.getBoundingClientRect();
    let count = 0, sumX = 0, sumY = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] < 95 || data[i + 2] < 95 || data[i] - data[i + 1] < 55 || data[i + 2] - data[i + 1] < 55) continue;
      const x = (i / 4) % width, y = Math.floor(i / 4 / width);
      if (x < map.left || x >= map.right || y < map.top || y >= map.bottom) continue;
      count++;
      sumX += x;
      sumY += y;
    }
    return count ? { count, x: sumX / count, y: sumY / count } : null;
  }, png.toString("base64"));
}

function modelPoints(area: typeof windAreas[number], speed: number) {
  const points = [];
  const radians = Math.PI / 180;
  const lat = area.lat * radians;
  for (let row = -2; row <= 2; row++) {
    for (let col = -2; col <= 2; col++) {
      const arc = Math.hypot(row, col) * area.spacing / 6371;
      if (arc * 6371 > area.radius) continue;
      const bearing = Math.atan2(col, row);
      const gridLat = Math.asin(Math.sin(lat) * Math.cos(arc) + Math.cos(lat) * Math.sin(arc) * Math.cos(bearing));
      const gridLon = Math.atan2(Math.sin(bearing) * Math.sin(arc) * Math.cos(lat), Math.cos(arc) - Math.sin(lat) * Math.sin(gridLat));
      points.push({ id: `regional:${row}:${col}`, lat: gridLat / radians, lon: area.lon + gridLon / radians, speed_mps: speed, from_deg: 90 });
    }
  }
  return points;
}

async function windPixelBands(page: Page, before: Buffer, after: Buffer) {
  return page.evaluate(async snapshots => {
    const images = await Promise.all(snapshots.map(async png => {
      const bytes = Uint8Array.from(atob(png), c => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
      context.drawImage(bitmap, 0, 0);
      const image = context.getImageData(0, 0, bitmap.width, bitmap.height);
      bitmap.close();
      return image;
    }));
    const [{ data, width, height }, { data: wind }] = images;
    const shadeThreshold = 16;
    const minimumShadedRows = height * 0.025;
    const minimumDiskWidth = width * 0.10;
    const columns = Array<number>(width).fill(0);
    for (let i = 0; i < data.length; i += 4) {
      if (wind[i + 1] - data[i + 1] < shadeThreshold) continue;
      columns[i / 4 % width]++;
    }
    const bands: { start: number; end: number }[] = [];
    columns.forEach((count, x) => {
      if (count < minimumShadedRows) return;
      const last = bands.at(-1);
      if (last && x <= last.end + 4) last.end = x;
      else bands.push({ start: x, end: x });
    });
    return { width, bands: bands.filter(({ start, end }) => end - start >= minimumDiskWidth) };
  }, [before.toString("base64"), after.toString("base64")]);
}

for (const initialScope of ["nationwide", "airport"] as const) {
  const startsNationwide = initialScope === "nationwide";
  const tag = startsNationwide ? "@hosted-weather" : ["@hosted-weather", "@touch-weather"];
  test(`keeps an in-flight ${initialScope} wind request after switching away and back`, { tag }, async ({ page, hasTouch }) => {
    const release = Promise.withResolvers<void>();
    const delayedRegion = startsNationwide ? "my-east" : "my-wbgz";
    const requests = await serveRegions(page, { delayedWind: { region: delayedRegion, ready: release.promise } });
    const requestCount = (region: string) => requests.filter(request => request === `${region}/wind_regional`).length;
    await serveRainViewer(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.clock.install();
    await page.goto("./");
    await page.getByLabel(hasTouch ? "Map region" : "Airspace region", { exact: true }).selectOption("malaysia");
    await chooseAirport(page, "WBGZ");
    const weather = page.getByRole("region", { name: "Weather layers" });
    const activate = (control: Locator) => hasTouch ? control.tap() : control.click();
    if (!(await weather.isVisible())) {
      await activate(page.getByRole("group", { name: "Map panels" }).getByRole("button", { name: "Weather", exact: true }));
    }
    const nationwide = weather.getByRole("button", { name: "Nationwide wind", exact: true });
    const airport = weather.getByRole("button", { name: "Airport wind", exact: true });
    const eastStatus = weather.getByText("East Malaysia", { exact: true }).locator("..").getByRole("status");
    const airportStatus = weather.getByRole("status").filter({ hasText: /\b1 model point\b/ });

    // Keep the browser's request deadline paused while the fixture holds the response.
    await page.clock.pauseAt(Date.now() + 5 * 60_000);
    try {
      await activate(startsNationwide ? nationwide : weather.getByRole("button", { name: "Wind", exact: true }));
      await expect.poll(() => requestCount(delayedRegion)).toBe(1);
      await activate(startsNationwide ? airport : nationwide);
      await expect(startsNationwide ? airportStatus : eastStatus.filter({ hasText: "21 model points" })).toBeVisible();
      await activate(startsNationwide ? nationwide : airport);
      const loading = startsNationwide ? eastStatus : weather.getByRole("status").filter({ hasText: /^Loading weather…$/ });
      await expect(loading).toHaveText("Loading weather…");
      release.resolve();
      await expect(startsNationwide ? eastStatus.filter({ hasText: "21 model points" }) : airportStatus).toBeVisible();
      expect(requestCount("my-east")).toBe(1);
      expect(requestCount("my-wbgz")).toBe(1);
    } finally {
      release.resolve();
    }
  });
}

for (const device of ["desktop", "phone"] as const) {
  test.describe(device, () => {
    const phone = device === "phone";
    test.use({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: phone });
    test("renders both nationwide wind disks with a gap at one zoom", async ({ page }, info) => {
      info.setTimeout(120_000);
      await page.emulateMedia({ reducedMotion: "reduce" });
      const requests = await serveRegions(page);
      const release = windAreas.map(() => Promise.withResolvers<void>());
      const modelAt = Math.floor(Date.now() / 900_000) * 900;
      await page.route("**/api/weather?*", async route => {
        const params = new URL(route.request().url()).searchParams;
        const index = windAreas.findIndex(area => area.id === params.get("region"));
        if (index < 0 || params.get("layer") !== "wind_regional") return route.fallback();
        await release[index].promise;
        const area = windAreas[index];
        const validAt = modelAt - index * 900;
        return route.fulfill({ json: {
          layer: "wind_regional", region: area.id, state: "fresh", observed_at: validAt,
          fetched_at: Math.floor(Date.now() / 1000), retry_after: 900, message: null, kind: "model",
          source: "Open-Meteo", height_m: 10, coverage_km: area.radius, points: modelPoints(area, index ? 10 : 2),
        } });
      });
      await page.goto("./");
      const activate = (control: Locator) => phone ? control.tap() : control.click();
      const region = page.getByLabel(phone ? "Map region" : "Airspace region", { exact: true });
      const panels = page.getByRole("group", { name: "Map panels" });
      const weatherTab = panels.getByRole("button", { name: "Weather", exact: true });
      const weather = page.getByRole("region", { name: "Weather layers" });
      const nationwide = weather.getByRole("button", { name: "Nationwide wind", exact: true });
      const local = weather.getByRole("button", { name: "Airport wind", exact: true });
      const status = windAreas.map(({ name }) => weather.getByText(name, { exact: true }).locator("..").getByRole("status"));
      const target = () => page.evaluate(() => window.__changiBenchmark?.cameraCenter?.lon);
      const cameraHeight = () => page.evaluate(() => window.__changiBenchmark?.cameraHeight ?? 0);

      await region.selectOption("malaysia");
      await chooseAirport(page, "WBGZ");
      await activate(weatherTab);
      await activate(weather.getByRole("button", { name: "Wind", exact: true }));
      await expect(weather.getByRole("status").filter({ hasText: "1 model point" })).toBeVisible();
      await expectMap.poll(target).toBeCloseTo(bario.lon, 1);
      const airportHeight = await cameraHeight();
      await activate(nationwide);
      await expect(local).toBeVisible();
      await expect(page.getByRole("button", { name: /Choose Malaysia airport, Bario/ })).toBeVisible();
      await expectMap.poll(cameraHeight).toBeGreaterThan(airportHeight * 2);

      const canvas = page.locator(".cesium-widget canvas");
      const mapOnly = {
        scale: "css" as const,
        style: "body * { visibility: hidden !important } .cesium-widget canvas { visibility: visible !important }",
      };
      const before = await canvas.screenshot(mapOnly);
      const readBands = async () => windPixelBands(page, before, await canvas.screenshot(mapOnly));
      release[0].resolve();
      await expectMap.poll(async () => (await readBands()).bands.length).toBe(1);
      release[1].resolve();
      await expectMap.poll(async () => (await readBands()).bands.length).toBe(2);
      const { width, bands: [west, east] } = await readBands();
      expect(west.start, "The western disk is inside the screen").toBeGreaterThan(4);
      expect(east.end, "The eastern disk is inside the screen").toBeLessThan(width - 4);
      expect(east.start - west.end, "The sea gap separates the wind shading").toBeGreaterThan(width * 0.025);
      for (const [index, areaStatus] of status.entries()) {
        await expect(areaStatus).toContainText(malaysiaTime(modelAt - index * 900));
        await expect(areaStatus).toContainText("21 model points");
      }
      await page.screenshot({ path: info.outputPath(device + "-malaysia-nationwide-wind.png") });
      await activate(local);
      await expect(nationwide).toBeVisible();
      await expect(weather.getByRole("status").filter({ hasText: "1 model point" })).toBeVisible();
      await expectMap.poll(target).toBeCloseTo(bario.lon, 1);
      await expect(weather.getByText("East Malaysia", { exact: true })).toHaveCount(0);

      await activate(nationwide);
      await expect(local).toBeVisible();
      await region.selectOption("singapore");
      await expect(page.getByRole("button", { name: "Changi outlook", exact: true })).toBeVisible();
      await expect(nationwide).toHaveCount(0);
      await expect(local).toHaveCount(0);
      await expect.poll(() => requests.includes("singapore/wind_regional")).toBe(true);
    });

    test("switches from Kuala Lumpur traffic to Bario weather and back to Changi", async ({ page }, info) => {
      const requests = await serveRegions(page);
      await serveRainViewer(page);
      await page.goto("./");
      const region = page.getByLabel(phone ? "Map region" : "Airspace region", { exact: true });
      await expect(region.getByRole("option", { name: /London/ })).toHaveCount(0);
      await region.selectOption("malaysia");
      const search = page.getByRole("searchbox", { name: "Find Malaysia airport" });
      await search.fill("KUL");
      await page.getByRole("button", { name: /Kuala Lumpur International Airport.*KUL|KUL.*Kuala Lumpur International Airport/i }).click();
      const tabs = page.getByRole("group", { name: "Map panels" });
      await tabs.getByRole("button", { name: "Traffic", exact: true }).click();
      await page.getByRole("button", { name: "Select TEST 034" }).click();
      const details = page.getByRole("region", { name: "Selected aircraft details" });
      await expect(details.getByRole("heading", { name: "TEST 034" })).toBeVisible();
      await page.screenshot({ path: info.outputPath(device + "-malaysia-traffic.png") });
      await details.getByRole("button", { name: "Follow aircraft" }).click();
      const follow = page.getByRole("region", { name: "3D aircraft follow" });
      await expect(follow.getByRole("heading", { name: "TEST 034" })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(follow).toHaveCount(0);
      await page.getByRole("button", { name: /Choose Malaysia airport/ }).click();
      await search.fill("WBGZ");
      await page.getByRole("button", { name: /Bario.*WBGZ|WBGZ.*Bario/i }).click();
      await expect(details).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Select TEST 034" })).toHaveCount(0);
      await page.getByRole("button", { name: /Locate .*Bario/i }).click();
      await expect.poll(() => page.evaluate(airport => {
        const center = window.__changiBenchmark?.cameraCenter;
        return center && Math.abs(center.lon - airport.lon) < 0.05 && Math.abs(center.lat - airport.lat) < 0.05;
      }, bario)).toBe(true);
      await tabs.getByRole("button", { name: "Weather", exact: true }).click();
      const weather = page.getByRole("region", { name: "Weather layers" });
      await expect(weather.getByRole("button", { name: "Rain radar", exact: true })).toHaveAttribute("aria-pressed", "false");
      await weather.getByRole("button", { name: "Wind", exact: true }).click();
      await expect.poll(() => requests.includes("my-wbgz/wind_regional")).toBe(true);
      await page.getByRole("button", { name: "Airport outlook", exact: true }).click();
      const outlook = page.getByRole("dialog", { name: /Bario/i });
      await expect(outlook.getByText("82%", { exact: true })).toBeVisible();
      await expect(outlook.getByText("1008 hPa", { exact: true })).toBeVisible();
      await expect(outlook.getByText("Stale", { exact: true })).toBeVisible();
      await expect(outlook.getByRole("listitem")).toHaveCount(5);
      await page.screenshot({ path: info.outputPath(device + "-bario-weather.png") });
      await outlook.getByRole("button", { name: /Close.*outlook/i }).click();
      await region.selectOption("singapore");
      await expect(page.getByRole("button", { name: "Changi outlook", exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: /Locate .*Bario/i })).toHaveCount(0);
      await expect(weather.getByRole("button", { name: "Rain radar", exact: true })).toBeEnabled();
      await page.screenshot({ path: info.outputPath(device + "-singapore.png") });
      expect(requests.filter(request => request.startsWith("my-") && request.includes("radar"))).toEqual([]);
    });

    test("renders and replays Senai radar, then clears it when changing airports", async ({ page }, info) => {
      info.setTimeout(180_000);
      await page.emulateMedia({ reducedMotion: "reduce" });
      let callsign = "RADAR 101";
      const requests = await serveRegions(page, { senaiCallsign: () => callsign });
      const kluangFrame = Promise.withResolvers<void>();
      await serveRainViewer(page, { kluangReady: kluangFrame.promise });
      await page.goto("./");

      const activate = (control: Locator) => phone ? control.tap() : control.click();
      const region = page.getByLabel(phone ? "Map region" : "Airspace region", { exact: true });
      const panels = page.getByRole("group", { name: "Map panels" });
      const weatherTab = panels.getByRole("button", { name: "Weather", exact: true });
      const trafficTab = panels.getByRole("button", { name: "Traffic", exact: true });
      const collapse = panels.getByRole("button", { name: "Collapse panels" });
      const locateSenai = page.getByRole("button", { name: /Locate Senai/ });
      const weather = page.getByRole("region", { name: "Weather layers" });
      const radar = weather.getByRole("button", { name: "Rain radar", exact: true });
      const historyButton = weather.getByRole("button", { name: "Past hour", exact: true });
      const credit = page.getByRole("link", { name: "Weather data by RainViewer", exact: true });
      const replay = weather.getByRole("region", { name: "Rain radar playback" });
      const play = replay.getByRole("button", { name: "Play radar", exact: true });
      const pause = replay.getByRole("button", { name: "Pause radar", exact: true });
      const replayTime = replay.getByRole("slider", { name: "Rain radar time" });
      const shown = replay.getByRole("status");
      const returnLive = replay.getByRole("button", { name: "Return to Live", exact: true });

      await region.selectOption("malaysia");
      await chooseAirport(page, "JHB");
      await activate(trafficTab);
      await expect(page.getByRole("button", { name: "Select RADAR 101" })).toBeVisible();
      await activate(locateSenai);
      await activate(weatherTab);
      await expect(radar).toBeEnabled();
      await activate(radar);
      await expect(weather.getByText(malaysiaTime(latestFrameAt), { exact: true })).toBeVisible();
      const gauge = weather.getByRole("region", { name: "Changi rain gauge" });
      await expect(gauge).toBeHidden();
      await expectCredit(credit);
      const opacity = weather.getByRole("slider", { name: "Radar opacity" });
      await opacity.fill("80");
      await expect(opacity).toHaveValue("80");
      await opacity.blur();
      await expectMap.poll(async () => (await mapEcho(page, info.outputPath("senai-live-radar.png")))?.count ?? 0).toBeGreaterThan(100);

      await activate(collapse);
      await expect.poll(() => page.evaluate(() => window.__changiBenchmark?.cameraHeight)).toBeCloseTo(18_000, 0);
      const canvas = (await page.locator(".cesium-widget canvas").boundingBox())!;
      const centerX = canvas.x + canvas.width / 2, centerY = canvas.y + canvas.height / 2;
      const atAirport = await mapEcho(page);
      expect(atAirport?.count ?? 0).toBeGreaterThan(100);
      expect(Math.abs(atAirport!.x - centerX)).toBeLessThan(16);
      expect(Math.abs(atAirport!.y - centerY)).toBeLessThan(16);
      await activate(page.getByRole("button", { name: "Zoom out", exact: true }));
      await expectMap.poll(() => page.evaluate(() => window.__changiBenchmark?.cameraHeight)).toBeCloseTo(27_000, 0);
      const zoomed = await mapEcho(page);
      expect(zoomed?.count ?? Infinity).toBeLessThan(atAirport!.count * 0.75);
      expect(Math.abs(zoomed!.x - centerX)).toBeLessThan(16);
      if (phone) {
        const cdp = await page.context().newCDPSession(page);
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: centerX, y: centerY }] });
        for (const dx of [12, 24, 36, 48]) {
          await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: centerX + dx, y: centerY }] });
        }
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await cdp.detach();
      } else {
        await page.mouse.move(centerX, centerY);
        await page.mouse.down();
        await page.mouse.move(centerX + 64, centerY, { steps: 8 });
        await page.mouse.up();
      }
      await expectMap.poll(() => page.evaluate(() => window.__changiBenchmark?.cameraCenter?.lon ?? Infinity), {
        message: "Dragging the map eastward moves its center west of Senai",
      }).toBeLessThan(senai.lon - 0.001);
      await expectMap.poll(async () => (await mapEcho(page))?.x ?? 0).toBeGreaterThan(centerX + 20);

      await activate(locateSenai);
      await activate(weatherTab);
      await activate(historyButton);
      await expect(play).toBeEnabled();
      await expect(shown).toContainText(malaysiaTime(firstFrameAt));
      await expectCredit(credit);
      await activate(play);
      await expectMap(shown).toContainText(malaysiaTime(middleFrameAt));
      await activate(pause);
      await expect(play).toBeEnabled();
      await expect(replayTime).toHaveAttribute("max", "2");
      await replayTime.fill("2");
      await expect(shown).toContainText(malaysiaTime(latestFrameAt));
      await replayTime.fill("0");
      await expect(shown).toContainText(malaysiaTime(firstFrameAt));
      await expectMap.poll(async () => (await mapEcho(page, info.outputPath("senai-radar-replay.png")))?.count ?? 0).toBeGreaterThan(10);

      callsign = "RADAR 202";
      await activate(trafficTab);
      await expect(page.getByRole("button", { name: "Select RADAR 202" })).toBeVisible({ timeout: 20_000 });
      await activate(weatherTab);
      await expect(shown).toContainText(malaysiaTime(firstFrameAt));
      await activate(returnLive);
      await expect(replay).toBeHidden();
      await expect(weather.getByText(malaysiaTime(latestFrameAt), { exact: true })).toBeVisible();
      await activate(historyButton);
      await expect(shown).toContainText(malaysiaTime(firstFrameAt));
      await activate(collapse);
      await expectMap.poll(async () => (await mapEcho(page))?.count ?? 0).toBeGreaterThan(10);

      try {
        await chooseAirport(page, "WMAP");
        await activate(weatherTab);
        await expect(replay).toBeHidden();
        await expect(weather.getByText(/\bMYT\b/)).toHaveCount(0);
        await activate(collapse);
        await expect.poll(() => page.evaluate(airport => {
          const center = window.__changiBenchmark?.cameraCenter;
          return center && Math.abs(center.lon - airport.lon) < 0.05 && Math.abs(center.lat - airport.lat) < 0.05;
        }, kluang)).toBe(true);
        await expectMap.poll(() => mapEcho(page)).toBeNull();
      } finally {
        kluangFrame.resolve();
      }
      await activate(weatherTab);
      await chooseAirport(page, "WBGZ");
      await expect(weather.getByText(malaysiaTime(latestFrameAt), { exact: true })).toBeVisible();
      await expect(historyButton).toBeEnabled();
      await expectMap.poll(() => mapEcho(page, info.outputPath("bario-dry-radar.png"))).toBeNull();
      for (const code of ["LKH", "LGL"]) {
        await chooseAirport(page, code);
        await expect(weather.getByText("Outside radar coverage", { exact: true })).toBeVisible();
        await expect(radar).toBeDisabled();
        await expect(weather.locator("button:enabled").filter({ hasText: "Past hour" })).toHaveCount(0);
        await expect(weather.getByText(/\bMYT\b/)).toHaveCount(0);
        await page.screenshot({ path: info.outputPath(`${code.toLowerCase()}-outside-radar-coverage.png`) });
      }

      expect(requests.filter(request => request.endsWith("/changi_rainfall"))).toEqual([]);
      await region.selectOption("singapore");
      await expect(credit).toHaveCount(0);
      await expect(weather.getByRole("link", { name: "MSS / NEA via data.gov.sg" })).toBeVisible();
      await expect(weather.getByRole("status").filter({ hasText: /^\d{2}:\d{2} SGT$/ })).toBeVisible();
      await expect(gauge).toContainText("0 mm in 5 min");
      await expect(historyButton).toBeEnabled();
      await expect(opacity).toBeVisible();
      expect(requests).toContain("singapore/radar_wide");
      expect(requests.filter(request => request.startsWith("my-") && request.includes("radar"))).toEqual([]);
    });
  });
}

for (const failure of ["manifest", "image"] as const) {
  test(`shows temporary availability when RainViewer's ${failure} request fails`, async ({ page }) => {
    await serveRegions(page);
    await serveRainViewer(page, { failure });
    await page.goto("./");
    await page.getByLabel("Airspace region", { exact: true }).selectOption("malaysia");
    await chooseAirport(page, "JHB");
    await page.getByRole("group", { name: "Map panels" }).getByRole("button", { name: "Weather", exact: true }).click();
    const weather = page.getByRole("region", { name: "Weather layers" });
    await weather.getByRole("button", { name: "Rain radar", exact: true }).click();
    await expect(weather.getByText(/radar temporarily unavailable/i)).toBeVisible();
    await expect(weather.getByText("Outside radar coverage", { exact: true })).toHaveCount(0);
    await expect(weather.getByText(/\bMYT\b/)).toHaveCount(0);
  });
}

test("keeps an airport visible when traffic is empty and weather is unavailable", async ({ page }) => {
  await serveRegions(page);
  await serveRainViewer(page);
  await page.route("**/api/weather?*", route => route.fulfill({ status: 503, json: {} }));
  await page.goto("./");
  await page.getByLabel("Airspace region", { exact: true }).selectOption("malaysia");
  await page.getByLabel("Find Malaysia airport").fill("LBU");
  await page.getByRole("button", { name: /Labuan Airport.*LBU/ }).click();
  const list = page.getByRole("region", { name: "Aircraft list" });
  await expect(list.getByRole("heading", { name: "Labuan Airport" })).toBeVisible();
  await expect(list.getByText("No aircraft reported", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Locate Labuan Airport" }).click();
  await page.getByRole("group", { name: "Map panels" }).getByRole("button", { name: "Weather" }).click();
  await page.getByRole("button", { name: "Airport outlook" }).click();
  const outlook = page.getByRole("dialog", { name: /Labuan Airport/ });
  await expect(outlook.getByRole("status")).toHaveText("Weather temporarily unavailable.");
  await expect(outlook.getByText(/^[0-9]+ hPa$/)).toHaveCount(0);
});
