import { expect, test, type Locator, type Page } from "@playwright/test";
import { resolveCabin } from "../src/cabin/catalog";
import { buildCabinLayout } from "../src/cabin/layout";
import type { Observation, Snapshot } from "../src/data/types";

const activate = (locator: Locator, phone: boolean) => phone ? locator.tap() : locator.click();

test.describe.configure({ mode: "parallel" });

async function selectAircraft(page: Page, observation: Observation, phone: boolean) {
  const label = observation.callsign ?? observation.provider_id;
  const list = page.getByRole("region", { name: "Aircraft list" });
  if (!(await list.isVisible())) {
    await activate(page.getByRole("group", { name: "Map panels" }).getByRole("button", { name: "Traffic", exact: true }), phone);
  }
  await activate(list.getByRole("button", { name: `Select ${label}`, exact: true }).first(), phone);
  const details = page.getByRole("region", { name: "Selected aircraft details" });
  await expect(details.getByRole("heading", { name: label, exact: true })).toBeVisible();
  return details;
}

for (const phone of [false, true]) {
  const device = phone ? "phone" : "desktop";
  test.describe(device, () => {
    test.use({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: phone, isMobile: phone, reducedMotion: "reduce" });

    test("shows the verified layout and unavailable state from real traffic", async ({ page }, testInfo) => {
      test.setTimeout(180_000);
      let snapshot: Snapshot | undefined;
      page.on("response", async response => {
        if (response.ok() && new URL(response.url()).pathname === "/api/aircraft") {
          const candidate = await response.json().catch(() => null) as Snapshot | null;
          if (candidate?.mode === "live") snapshot = candidate;
        }
      });
      await page.goto("./", { waitUntil: "domcontentloaded" });
      function observed() {
        if (!snapshot) return [];
        const { tracks, server_time } = snapshot;
        return tracks.map(track => track.latest).filter(aircraft =>
          aircraft.callsign && aircraft.registration && aircraft.position_time && server_time - aircraft.position_time < 75,
        );
      }
      const matching = () => observed().find(aircraft => resolveCabin("live", aircraft, Date.now()).kind === "verified");
      await expect.poll(() => matching()?.registration, { timeout: 90_000 }).toBeTruthy();
      const matched = matching()!;
      const match = resolveCabin("live", matched, Date.now());
      expect(match.kind).toBe("verified");
      if (match.kind !== "verified") throw new Error("Could not resolve the live registration");

      const details = await selectAircraft(page, matched, phone);
      await expect(details.getByText(`${match.profile.operator} · ${match.profile.configuration}`, { exact: true })).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath(`${device}-selected-flight.png`), animations: "disabled" });
      await activate(details.getByRole("button", { name: "Explore cabin" }), phone);
      const dialog = page.getByRole("dialog", { name: `${match.profile.aircraftName} cabin` });
      await expect(dialog.getByText(match.registration, { exact: false })).toBeVisible();
      const seats = buildCabinLayout(match.profile).rows.flatMap(row => row.seats);
      const windows = seats.filter(seat => seat.positionLabel === "Left window" && seat.wingLabel === "Over the wing");
      const chosen = windows.find(seat => seat.cabinClass === "Economy") ?? windows[0];
      if (!chosen) throw new Error(`The ${match.profile.id} layout needs an overwing window seat for the preview check`);
      const seatButton = dialog.getByRole("button", { name: chosen.id, exact: true });
      await activate(seatButton, phone);
      await expect(seatButton).toHaveAttribute("aria-pressed", "true");
      await page.screenshot({ path: testInfo.outputPath(`${device}-seat-map.png`), animations: "disabled" });
      await activate(dialog.getByRole("button", { name: `Preview from ${chosen.id}` }), phone);

      const look = dialog.getByRole("button", { name: "Look toward window" });
      const canvas = dialog.locator("canvas");
      await expect(look).toBeEnabled({ timeout: 20_000 });
      await expect(dialog.getByText("Some 3D details are approximate")).toBeVisible();
      const forward = await canvas.screenshot();
      await activate(look, phone);
      await expect.poll(async () => (await canvas.screenshot()).equals(forward)).toBe(false);
      await page.screenshot({ path: testInfo.outputPath(`${device}-window-view.png`), animations: "disabled" });
      await activate(dialog.getByRole("button", { name: "Close cabin" }), phone);

      const unmatched = () => observed().find(aircraft => aircraft.registration
        && resolveCabin("live", aircraft, Date.now()).kind === "unavailable");
      await expect.poll(() => unmatched()?.registration, { timeout: 30_000 }).toBeTruthy();
      const unknown = unmatched()!;
      const unknownDetails = await selectAircraft(page, unknown, phone);
      await expect(unknownDetails.getByText("Cabin layout unavailable", { exact: true })).toBeVisible();
      await expect(unknownDetails.getByRole("button", { name: "Explore cabin" })).toHaveCount(0);
      await page.screenshot({ path: testInfo.outputPath(`${device}-cabin-unavailable.png`), animations: "disabled" });
      const evidence = JSON.stringify({
        eligible: { callsign: matched.callsign, registration: matched.registration, profile: match.profile.id, seat: chosen.id, observedAt: matched.position_time },
        unavailable: { callsign: unknown.callsign, registration: unknown.registration, aircraftType: unknown.aircraft_type, observedAt: unknown.position_time },
      }, null, 2);
      await testInfo.attach("observed-aircraft", { contentType: "application/json", body: evidence });
      console.log(device, evidence);
    });
  });
}
