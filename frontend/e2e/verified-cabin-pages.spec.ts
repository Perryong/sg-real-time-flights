import { expect, type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import type { Snapshot } from "../src/data/types";
import { test } from "./hostedFixtures";

const firstFrame = (JSON.parse(readFileSync("../tests/fixtures/scenarios/changi-demo.json", "utf8")) as { frames: Snapshot[] }).frames[0];
const checkedAt = new Date("2026-12-14T05:00:00Z");
const cors = { "access-control-allow-origin": "*" };
const flights = [
  { callsign: "TGW501", registration: "9V-TRO", aircraft_type: "A320" },
  { callsign: "CPA502", registration: "B-LXA", aircraft_type: "A35K" },
  { callsign: "SIA503", registration: "9V-SMF", aircraft_type: "A359" },
  { callsign: "SIA504", registration: "9V-SHI", aircraft_type: "A359" },
  { callsign: "QTR505", registration: "A7-BBA", aircraft_type: "B77L" },
];

async function serveCabinTraffic(page: Page) {
  await page.clock.install({ time: checkedAt });
  const time = checkedAt.getTime() / 1000;
  const frame = structuredClone(firstFrame);
  let changed = false;
  let sequence = 0;
  Object.assign(frame, { mode: "live", scenario_time: null, server_time: time });
  Object.assign(frame.status, { mode: "live", upstream_state: "healthy", last_success: time, newest_position_time: time - 3 });
  frame.tracks = flights.map((flight, index) => {
    const track = structuredClone(frame.tracks[0]);
    const providerId = (0x76b100 + index).toString(16);
    track.id = `live:icao24:${providerId}`;
    Object.assign(track.latest, flight, {
      id: track.id, mode: "live", provider: "adsbfi", provider_id: providerId,
      lat: 1.4 + index / 50, lon: 104, ground: false,
      position_time: time - 3, provider_time: time - 3, receipt_time: time - 3,
    });
    track.history = [track.latest];
    return track;
  });
  await page.route("**/api/aircraft", async route => {
    frame.sequence = ++sequence;
    if (changed) frame.tracks[0].latest.aircraft_type = "A20N";
    await route.fulfill({ json: frame, headers: { ...cors, "x-response-time": String(time), "access-control-expose-headers": "X-Response-Time" } });
  });
  await page.route("**/api/weather?*", route => route.fulfill({ status: 503, json: {}, headers: cors }));
  await page.route("**/api/journey**", route => route.fulfill({ status: 503, json: {}, headers: cors }));
  return () => { changed = true; };
}

const activate = (button: Locator, phone: boolean) => phone ? button.tap() : button.click();

async function selectAircraft(page: Page, callsign: string, phone: boolean) {
  const traffic = page.getByRole("region", { name: "Aircraft list" });
  if (!(await traffic.isVisible())) {
    const panels = page.getByRole("group", { name: "Map panels" });
    await activate(panels.getByRole("button", { name: "Traffic", exact: true }), phone);
  }
  await activate(traffic.getByRole("button", { name: `Select ${callsign}`, exact: true }), phone);
  const details = page.getByRole("region", { name: "Selected aircraft details" });
  await expect(details.getByRole("heading", { name: callsign, exact: true })).toBeVisible();
  return details;
}

for (const phone of [false, true]) {
  test.describe(phone ? "phone" : "desktop", () => {
    test.use({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: phone, isMobile: phone, reducedMotion: "reduce" });

    test("uses a matched registration for the seat map and window view", { tag: "@verified-cabin" }, async ({ page }) => {
      await serveCabinTraffic(page);
      await page.goto("./");
      const scoot = await selectAircraft(page, "TGW501", phone);
      await expect(scoot.getByText("Scoot · 180 seats")).toBeVisible();
      await activate(scoot.getByRole("button", { name: "Explore cabin" }), phone);
      const narrow = page.getByRole("dialog", { name: "Airbus A320-200 cabin" });
      await expect(narrow.getByRole("region", { name: "Seat map" }).getByRole("button")).toHaveCount(180);
      await activate(narrow.getByRole("button", { name: "12A", exact: true }), phone);
      await expect(narrow.getByText(/17.8 in width.*39 in pitch/)).toBeVisible();
      await activate(narrow.getByRole("button", { name: "Preview from 12A" }), phone);
      const look = narrow.getByRole("button", { name: "Look toward window" });
      await expect(look).toBeEnabled({ timeout: 20_000 });
      await activate(look, phone);
      await expect(narrow.locator("canvas")).toBeVisible();
      await activate(narrow.getByRole("button", { name: "Back to seat map" }), phone);
      await expect(narrow.getByRole("button", { name: "12A", exact: true })).toHaveAttribute("aria-pressed", "true");
      await activate(narrow.getByRole("button", { name: "Close cabin" }), phone);

      const cathay = await selectAircraft(page, "CPA502", phone);
      await activate(cathay.getByRole("button", { name: "Explore cabin" }), phone);
      const wide = page.getByRole("dialog", { name: "Airbus A350-1000 cabin" });
      await expect(wide.getByRole("region", { name: "Seat map" }).getByRole("button")).toHaveCount(334);
      await expect(wide.getByRole("button", { name: "12K", exact: true })).toBeInViewport({ ratio: 1 });
      await activate(wide.getByRole("button", { name: "59A", exact: true }), phone);
      await expect(wide.getByText(/59A.*Windowless/)).toBeVisible();
      await activate(wide.getByRole("button", { name: "Preview from 59A" }), phone);
      await expect(wide.getByRole("button", { name: "Look toward window" })).toBeDisabled();
      await activate(wide.getByRole("button", { name: "Close cabin" }), phone);

      const qatar = await selectAircraft(page, "QTR505", phone);
      await expect(qatar.getByText("Cabin layout unavailable", { exact: true })).toBeVisible();
      await expect(qatar.getByRole("button", { name: "Explore cabin" })).toHaveCount(0);
    });
  });
}

test("the selected aircraft's registration selects the variant and a conflicting report closes the cabin", { tag: "@verified-cabin" }, async ({ page }) => {
  const reportConflict = await serveCabinTraffic(page);
  await page.goto("./");
  for (const [callsign, name, seats] of [["SIA503", "Long Haul", 253], ["SIA504", "Medium Haul", 303]] as const) {
    const details = await selectAircraft(page, callsign, false);
    await expect(details.getByText(`Singapore Airlines · ${name}`)).toBeVisible();
    await details.getByRole("button", { name: "Explore cabin" }).click();
    const dialog = page.getByRole("dialog", { name: "Airbus A350-900 cabin" });
    await expect(dialog.getByRole("region", { name: "Seat map" }).getByRole("button")).toHaveCount(seats);
    await dialog.getByRole("button", { name: "Close cabin" }).click();
  }
  const details = await selectAircraft(page, "TGW501", false);
  await details.getByRole("button", { name: "Explore cabin" }).click();
  const dialog = page.getByRole("dialog", { name: "Airbus A320-200 cabin" });
  await expect(dialog).toBeVisible();
  reportConflict();
  await page.clock.fastForward(16_000);
  await expect(dialog).toBeHidden();
  await expect(details.getByText("Cabin layout unavailable", { exact: true })).toBeVisible();
});
