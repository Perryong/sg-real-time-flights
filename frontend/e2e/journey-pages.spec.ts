import { expect, test, type Locator, type Route } from "@playwright/test";
import fs from "node:fs";
import type { Snapshot } from "../src/data/types";
import type { Journey } from "../src/journey/types";
import { stubMapTiles } from "./mapTile";
import { visibleMarkers } from "./visibleMarkers";

const leg: Journey = JSON.parse(fs.readFileSync("../tests/fixtures/journeys/sia132-20250518.json", "utf8"));
const demo: {frames: Snapshot[]} = JSON.parse(fs.readFileSync("../tests/fixtures/scenarios/changi-demo.json", "utf8"));
const observation = leg.points[1];

for (const mobile of [false, true]) {
  test.describe(mobile ? "phone" : "desktop", () => {
    test.use({viewport: mobile ? {width: 390, height: 844} : {width: 1440, height: 900}, hasTouch: mobile, isMobile: mobile, reducedMotion: "reduce"});

    test("tracks a dated international departure through regional exit", async ({page}, testInfo) => {
      test.setTimeout(90_000);
      const frame = structuredClone(demo.frames[0]);
      const now = observation.time;
      const [track] = frame.tracks;
      Object.assign(frame, {mode: "live", scenario_time: null, server_time: now, tracks: [track]});
      Object.assign(frame.status, {mode: "live", upstream_state: "healthy", newest_position_time: now});
      track.id = "live:icao24:76b4ec";
      Object.assign(track.latest, {id: track.id, provider_id: "76b4ec", mode: "live", callsign: "SIA132",
        provider: "ADSB.lol archive replay", aircraft_type: "B738", registration: "9V-MGL", position_time: now,
        receipt_time: now, lat: observation.lat, lon: observation.lon, alt_baro_m: observation.altitude_ft! * 0.3048 });
      track.history = [track.latest];

      let exited = false;
      const queries: URLSearchParams[] = [];
      await page.clock.install({time: new Date(now * 1000)});
      await page.route("**/api/aircraft*", route => route.fulfill({json: {
        ...frame, sequence: exited ? 2 : 1, tracks: exited ? [] : [track],
      }}));
      await page.route("**/api/weather*", route => route.fulfill({status: 503, body: ""}));
      await page.route("**/api/journey?*", route => {
        queries.push(new URL(route.request().url()).searchParams);
        return route.fulfill({json: {journey: exited ? leg : {...leg, status: "airborne", points: leg.points.slice(0, 20)}}});
      });
      await page.goto("./");
      await expect(page.locator(".cesium-widget canvas")).toBeVisible();
      if (mobile) {
        const controls = page.getByRole("group", {name:"Map panels"});
        const collapse = controls.getByRole("button", {name:"Collapse panels"});
        if (await collapse.isVisible()) await collapse.tap();
        await expect.poll(async () => (await visibleMarkers(page)).amber.length, {timeout: 20_000}).toBeGreaterThan(8);
        const points = (await visibleMarkers(page)).amber;
        const mid = points[Math.floor(points.length / 2)];
        await page.touchscreen.tap(mid.x, mid.y);
      } else {
        await page.getByRole("button", {name:"Select SIA132"}).click();
      }
      const panel = page.getByRole("region", {name:"Flight journey"});
      await expect(panel.getByText("Intended arrival")).toBeVisible();
      await expect(panel.getByText("PEN", {exact:true})).toBeVisible();
      await panel.getByRole("button", {name:"Fit journey"}).click();
      if (mobile) {
        const chart = panel.locator(".journey-plot");
        await chart.tap({position:{x:65,y:30}});
        await expect(panel.getByText("Selected point")).toBeVisible();
      }
      await page.clock.runFor(2_000);
      await page.waitForLoadState("networkidle", {timeout:8000}).catch(() => {});
      await page.screenshot({path: testInfo.outputPath("partial.png")});

      exited = true;
      await page.clock.fastForward(16_000);
      await expect(page.getByText("LAST REGIONAL CONTACT")).toBeVisible();
      await expect(panel.getByText("Intended arrival")).toBeVisible();
      await page.clock.fastForward(300_000);
      await expect(panel.getByText("Arrival", {exact:true})).toBeVisible();
      expect(queries.at(-1)?.get("id")).toBe(leg.id);
      expect(queries.at(-1)?.get("observed_at")).toBe(String(Math.floor(now)));
      const slider = panel.getByRole("slider", {name:"Altitude observation"});
      await panel.getByRole("button", {name:"Fit journey"}).click();
      const penang = leg.points.findLast(point => point.altitude_ft !== null)!;
      // Move the chart cursor to the last measured approach altitude outside the regional circle.
      await slider.focus();
      await slider.press("End");
      for (let i = leg.points.length - 1; i > leg.points.indexOf(penang); i--) await slider.press("ArrowLeft");
      await expect(slider).toHaveAttribute("aria-valuetext", new RegExp(penang.altitude_ft!.toLocaleString("en-US") + " ft"));
      await expect(panel.getByText(/track gaps/)).toBeVisible();
      await panel.getByRole("button", {name:"Fit journey"}).click();
      await page.clock.runFor(2_000);
      await page.waitForLoadState("networkidle", {timeout:8000}).catch(() => {});
      await page.screenshot({path:testInfo.outputPath("completed.png")});
      await page.clock.fastForward(300_000);
      expect(queries.filter(query => query.has("id"))).toHaveLength(1);
    });

    test("shows usual airport codes only for missing live endpoints", async ({page}, testInfo) => {
      const now = Date.parse("2025-05-20T10:05:00Z") / 1000;
      await page.clock.setFixedTime(new Date(now * 1000));
      await stubMapTiles(page);
      const frame = structuredClone(demo.frames[0]);
      Object.assign(frame, {mode:"live", scenario_time:null, server_time:now});
      Object.assign(frame.status, {mode:"live", upstream_state:"healthy", newest_position_time:now});
      const callsigns = ["TEST131", "TEST901", "TEST225", "TEST417", "TEST509", "TEST630", "TEST999", null];
      frame.tracks = callsigns.map((callsign, index) => {
        const track = structuredClone(frame.tracks[0]);
        const hex = "abcd0" + index;
        track.id = "live:icao24:" + hex;
        Object.assign(track.latest, {id:track.id, provider:"Test feed", provider_id:hex, mode:"live", callsign,
          position_time:now, receipt_time:now, lat:1.48, lon:103.94 + index * 0.1,
          route:callsign === "TEST131" || callsign === "TEST225" ? {
            provider:"flyitalyadsb", callsign, origin:callsign === "TEST131" ? "WMKP" : "WSSS", destination:"WMKK",
            origin_iata:callsign === "TEST131" ? "PEN" : "SIN", destination_iata:"KUL", observed_count:9,
            last_seen_day:"2025-05-20", retrieved_at:now,
          } : null});
        track.history = [track.latest];
        return track;
      });
      const datedRequests: string[] = [];
      const usualRequests: string[] = [];
      let lateRoute: Route | undefined;
      const usualAirports = new Map<string, {origin: string | null; destination: string | null}>([
        ["TEST417", {origin:"JHB", destination:"BKK"}],
        ["TEST509", {origin:"HKG", destination:null}],
      ]);
      await page.route("**/api/aircraft*", route => route.fulfill({json:frame}));
      await page.route("**/api/weather*", route => route.fulfill({status:503,body:""}));
      await page.route("**/api/journey?*", route => {
        const callsign = new URL(route.request().url()).searchParams.get("callsign")!;
        datedRequests.push(callsign);
        const airport = callsign === "TEST131" ? leg.origin : {icao:"WIII",iata:"CGK",name:"Soekarno–Hatta",city:"Jakarta",lat:-6.13,lon:106.66};
        const journey = callsign !== "TEST131" && callsign !== "TEST901" ? null : {id:callsign,callsign,status:"airborne",source:"Test provider",
          origin: callsign === "TEST131" ? null : leg.destination,destination:airport, points:[
            {time:now,lat:1.48,lon:103.94,altitude_ft:15000,estimated:false}]};
        return route.fulfill({json:{journey}});
      });
      await page.route("**/api/journey/usual?*", route => {
        const callsign = new URL(route.request().url()).searchParams.get("callsign")!;
        usualRequests.push(callsign);
        if (callsign === "TEST630") {
          lateRoute = route;
          return;
        }
        return route.fulfill({json:{callsign, ...(usualAirports.get(callsign) ?? {origin:null, destination:null})}});
      });
      await page.goto("./");
      const panel = page.getByRole("region",{name:"Flight journey"});
      const endpoint = (label: string) => panel.locator(".journey-endpoint").filter({has: page.getByText(label, {exact:true})}).locator("dd strong");
      const historySource = panel.getByRole("link", {name:"FlyItalyADSB", exact:true});
      const unknownAirport = panel.getByText("Unknown airport");
      async function select(callsign: string) {
        if (mobile) await page.getByRole("group",{name:"Map panels"}).getByRole("button",{name:"Traffic",exact:true}).click();
        await page.getByRole("button",{name:`Select ${callsign}`,exact:true}).click();
      }

      await select("TEST131");
      await expect(endpoint("Usual departure")).toHaveText("PEN");
      await expect(endpoint("Intended arrival")).toHaveText("SIN");
      await select("TEST901");
      await expect(endpoint("Departure")).toHaveText("PEN");
      await expect(endpoint("Intended arrival")).toHaveText("CGK");
      await select("TEST225");
      await expect(endpoint("Usual departure")).toHaveText("SIN");
      await expect(endpoint("Usual arrival")).toHaveText("KUL");
      const route = panel.locator(".journey-route");
      await expect(route.getByRole("link")).toHaveCount(0);
      await expect(route.locator(".journey-route-arrow")).toBeVisible();
      expect(usualRequests).toEqual([]);

      await select("TEST417");
      await expect(endpoint("Usual departure")).toHaveText("JHB");
      await expect(endpoint("Usual arrival")).toHaveText("BKK");
      await expect(historySource).toBeVisible();
      await route.scrollIntoViewIfNeeded();
      await page.screenshot({path:testInfo.outputPath("usual-route.png")});

      await select("TEST509");
      await expect(endpoint("Usual departure")).toHaveText("HKG");
      await expect(endpoint("Intended arrival")).toHaveText("Unknown airport");
      await expect(historySource).toBeVisible();

      await select("TEST630");
      await expect.poll(() => usualRequests.at(-1)).toBe("TEST630");
      const [unsupported] = await Promise.all([
        page.waitForResponse(response => response.url().includes("/api/journey/usual?callsign=TEST999")),
        select("TEST999"),
      ]);
      await unsupported.finished();
      const pending = lateRoute!;
      await pending.fulfill({json:{callsign:"TEST630", origin:"NRT", destination:"HND"}});
      const staleResponse = await pending.request().response();
      if (staleResponse) {
        await staleResponse.finished();
        await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      }
      await expect(panel.getByText("Regional observations")).toBeVisible();
      await expect(unknownAirport).toHaveCount(2);
      await expect(historySource).toHaveCount(0);

      await select("abcd07");
      await expect(unknownAirport).toHaveCount(2);
      expect(datedRequests).toEqual(callsigns.filter(Boolean));
      expect(usualRequests).toEqual(["TEST417", "TEST509", "TEST630", "TEST999"]);
    });
  });
}

test.describe("completed Changi flights", () => {
  test.use({timezoneId: "Pacific/Kiritimati"});
  test.beforeEach(async ({page}) => {
    await page.clock.setFixedTime(new Date("2025-05-20T10:05:00Z"));
    await page.route("**/api/aircraft*", route => route.fulfill({status:503, body:""}));
    await page.route("**/api/weather*", route => route.fulfill({status:503, body:""}));
    await stubMapTiles(page);
  });

  for (const mobile of [false, true]) {
    test.describe(mobile ? "phone" : "desktop", () => {
      test.use({
        viewport: mobile ? {width:390, height:844} : {width:1440, height:900},
        hasTouch: mobile, isMobile: mobile, reducedMotion: "reduce",
      });

      test("browses by UTC date and replays the selected leg", async ({page}, testInfo) => {
        const date = "2025-05-18";
        const icao = "76b4ec";
        const departureStart = 1747527781;
        const arrivalStart = Date.parse("2025-05-18T23:50:00Z") / 1000;
        const arrivalEnd = Date.parse("2025-05-19T00:20:00Z") / 1000;
        const departure: Journey = {...leg, status:"completed", source:"FlyItalyADSB"};
        const arrival: Journey = {
          ...departure, id:"overnight-sia132", origin:{
            icao:"WIII", iata:"CGK", name:"Soekarno–Hatta International Airport", city:"Jakarta", lat:-6.13, lon:106.66,
          },
          destination:leg.origin, departureTime:arrivalStart, arrivalTime:arrivalEnd,
          points:[
            {time:arrivalStart, lat:-6.13, lon:106.66, altitude_ft:3450, estimated:false},
            {time:arrivalEnd, lat:1.3644, lon:103.9915, altitude_ft:800, estimated:false},
          ],
        };
        const legs = [
          {icao, start:arrivalStart, callsign:arrival.callsign, origin:arrival.origin, destination:arrival.destination,
            direction:"arrival", eventTime:arrivalEnd},
          {icao, start:departureStart, callsign:departure.callsign, origin:departure.origin, destination:departure.destination,
            direction:"departure", eventTime:departureStart},
        ];
        const journeys = new Map([[String(arrivalStart), arrival], [String(departureStart), departure]]);
        const requests: Record<string, string>[] = [];
        await page.route("**/api/journey/completed?*", route => {
          const query = Object.fromEntries(new URL(route.request().url()).searchParams);
          requests.push(query);
          return route.fulfill({json: query.start ? {journey:journeys.get(query.start) ?? null} : {legs}});
        });

        async function openLeg(row: Locator, start: number, journeyId: string) {
          const [response] = await Promise.all([
            page.waitForResponse(response => {
              const url = new URL(response.url());
              return url.pathname.endsWith("/api/journey/completed") && url.searchParams.get("start") === String(start);
            }, {timeout:10_000}),
            row.click(),
          ]);
          expect(response.ok()).toBe(true);
          expect(await response.json()).toMatchObject({journey:{id:journeyId}});
        }

        await page.goto("./");
        await page.getByRole("button", {name:"Completed flights", exact:true}).click();
        const archive = page.getByRole("region", {name:"Completed flights"});
        const dateInput = archive.getByLabel("UTC date", {exact:true});
        await expect(dateInput).toHaveValue("2025-05-19");
        await expect(dateInput).toHaveAttribute("min", "2025-05-13");
        await expect(dateInput).toHaveAttribute("max", "2025-05-19");
        await dateInput.fill(date);
        await archive.getByRole("button", {name:"Find flights", exact:true}).click();
        const rows = archive.getByRole("button", {name:/SIA132/});
        await expect(rows).toHaveText([/19 May, 00:20 UTC/, /18 May, 00:23 UTC/]);
        const arrivalRow = rows.filter({hasText:"19 May, 00:20 UTC"});
        const departureRow = rows.filter({hasText:"18 May, 00:23 UTC"});
        await expect(arrivalRow).toContainText("Arrival");
        await expect(arrivalRow).toContainText(/CGK.*SIN/);
        await expect(departureRow).toContainText("Departure");
        await expect(departureRow).toContainText(/SIN.*PEN/);
        await expect(archive.getByRole("link", {name:"FlyItalyADSB", exact:true})).toBeVisible();
        expect(requests).toEqual([{date}]);
        await expect(page.locator(".cesium-widget canvas")).toBeVisible();
        await page.screenshot({path:testInfo.outputPath("archive-results.png")});

        await openLeg(arrivalRow, arrivalStart, arrival.id);
        const replay = archive.getByRole("region", {name:"Flight journey"});
        const altitude = replay.getByRole("slider", {name:"Altitude observation"});
        await expect(replay.getByText("CGK", {exact:true})).toBeVisible();
        await expect(replay.getByText("SIN", {exact:true})).toBeVisible();
        await replay.getByRole("button", {name:"Fit journey"}).click();
        await altitude.press("Home");
        await expect(altitude).toHaveAttribute("aria-valuetext", /07:50:00 SGT.*3,450 ft/);
        await altitude.press("End");
        await expect(altitude).toHaveAttribute("aria-valuetext", /08:20:00 SGT.*800 ft/);
        await page.screenshot({path:testInfo.outputPath("archive-replay.png")});
        await archive.getByRole("button", {name:"Back to results"}).click();
        await expect(dateInput).toHaveValue(date);
        await expect(rows).toHaveCount(2);
        await expect(replay).toHaveCount(0);
        expect(requests).toEqual([{date}, {date, icao, start:String(arrivalStart)}]);

        await openLeg(departureRow, departureStart, departure.id);
        await expect(replay.getByText("SIN", {exact:true})).toBeVisible();
        await expect(replay.getByText("PEN", {exact:true})).toBeVisible();
        await altitude.press("Home");
        await expect(altitude).toHaveAttribute("aria-valuetext", /1,275 ft/);
        expect(requests).toEqual([
          {date}, {date, icao, start:String(arrivalStart)}, {date, icao, start:String(departureStart)},
        ]);
        await archive.getByRole("button", {name:"Close completed flights"}).click();
        await expect(archive).toHaveCount(0);
      });
    });
  }

  test("distinguishes partial, empty and unavailable archive days", async ({page}) => {
    const partial = "Changi departure observations are unavailable for this UTC date.";
    const unavailable = "Changi archive coverage is unavailable for this UTC date.";
    const results = {
      "2025-05-19": {legs:[
        {icao:"abc123", start:1747612800, callsign:null, origin:null, destination:leg.origin, direction:"arrival", eventTime:null},
      ], reason:partial, retryable:true},
      "2025-05-18": {legs:[]},
      "2025-05-13": {legs:null, reason:unavailable, retryable:true},
    };
    await page.route("**/api/journey/completed?*", route => {
      const date = new URL(route.request().url()).searchParams.get("date") as keyof typeof results;
      return route.fulfill({json:results[date]});
    });
    await page.goto("./");
    await page.getByRole("button", {name:"Completed flights", exact:true}).click();
    const archive = page.getByRole("region", {name:"Completed flights"});
    const dateInput = archive.getByLabel("UTC date", {exact:true});
    const find = archive.getByRole("button", {name:"Find flights", exact:true});
    const flight = archive.getByRole("button", {name:/Aircraft ABC123/});
    await find.click();
    await expect(archive.getByText(partial)).toBeVisible();
    await expect(flight).toContainText("Unknown airport");
    await expect(flight).toContainText("Time unavailable");

    await dateInput.fill("2025-05-18");
    await find.click();
    const empty = archive.getByText(/No flights were observed/);
    await expect(empty).toBeVisible();
    await expect(flight).toHaveCount(0);
    await expect(archive.getByText(partial)).toHaveCount(0);

    await dateInput.fill("2025-05-13");
    await find.click();
    await expect(archive.getByText(unavailable)).toBeVisible();
    await expect(empty).toHaveCount(0);
  });
});
