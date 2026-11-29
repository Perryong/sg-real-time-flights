import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import airports from "../../data/malaysia/airports.json" with { type: "json" };
import { stubMapTiles } from "./mapTile";

const demo = JSON.parse(readFileSync("../tests/fixtures/scenarios/changi-demo.json", "utf8"));
const bario = airports.find(airport => airport.icao === "WBGZ")!;
const klia = airports.find(airport => airport.icao === "WMKK")!;

async function serveRegions(page: Page) {
  const weatherRequests: string[] = [];
  await stubMapTiles(page);
  await page.addInitScript(() => {
    window.__changiBenchmark = { frames: [], ready: false, failed: false, lastRender: 0, aircraftCount: 0, visibleCount: 0 };
  });
  await page.route("**/api/journey**", route => route.fulfill({ json: { journey: null } }));
  await page.route("**/api/aircraft*", route => {
    const region = new URL(route.request().url()).searchParams.get("region");
    const now = Date.now() / 1000;
    const frame = structuredClone(demo.frames[0]);
    Object.assign(frame, { mode: "live", scenario_time: null, server_time: now });
    Object.assign(frame.status, { mode: "live", upstream_state: "healthy", movements: null, last_success: now });
    const track = frame.tracks[0];
    track.id = "live:icao24:abc123";
    Object.assign(track.latest, {
      id: track.id, mode: "live", callsign: "TEST 034", ground: false,
      lat: klia.lat + 0.1, lon: klia.lon, alt_geom_m: 2500, position_time: now, provider_time: now, receipt_time: now,
    });
    track.history = [track.latest];
    frame.tracks = region === "my-wmkk" ? [track] : [];
    return route.fulfill({ json: frame });
  });
  await page.route("**/api/weather?*", route => {
    const params = new URL(route.request().url()).searchParams;
    const layer = params.get("layer");
    const region = params.get("region") ?? "singapore";
    weatherRequests.push(region + "/" + layer);
    const now = Math.floor(Date.now() / 1000);
    const airport = region === "my-wbgz" ? bario : klia;
    const core = { layer, region, state: "fresh", observed_at: now, fetched_at: now, retry_after: 900, message: null };
    if (layer === "wind_regional") {
      return route.fulfill({ json: { ...core, kind: "model", source: "Open-Meteo", height_m: 10,
        coverage_km: 200, points: [{ id: "wind-test", lat: airport.lat, lon: airport.lon, speed_mps: 5, from_deg: 90 }] } });
    }
    if (layer !== "changi_outlook" || region === "singapore") return route.fulfill({ status: 503, json: {} });
    const day = Math.floor((now + 8 * 3600) / 86400);
    return route.fulfill({ json: {
      ...core, state: "stale", observed_at: now - 2100, source: "Open-Meteo",
      location: { name: airport.name, lat: airport.lat, lon: airport.lon },
      current: { humidity_pct: 82, pressure_msl_hpa: 1008 },
      daily: [1,2,3,4,5].map(i => ({
        date: new Date((day + i) * 86400000).toISOString().slice(0, 10), weather_code: 3, low_c: 23, high_c: 30,
      })),
    } });
  });
  return weatherRequests;
}

for (const device of ["desktop", "phone"] as const) {
  test.describe(device, () => {
    const phone = device === "phone";
    test.use({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: phone });
    test("switches from Kuala Lumpur traffic to Bario weather and back to Changi", async ({ page }, info) => {
      const requests = await serveRegions(page);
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
      await expect(weather.getByRole("button", { name: "Rain radar", exact: true })).toBeDisabled();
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
  });
}

test("keeps an airport visible when traffic is empty and weather is unavailable", async ({ page }) => {
  await serveRegions(page);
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
