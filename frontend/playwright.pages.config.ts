import {defineConfig} from "@playwright/test";
export default defineConfig({
  testDir:"./e2e", testMatch:process.env.MALAYSIA_PAGES_TEST ? "malaysia-pages.spec.ts" : process.env.JOURNEY_PAGES_TEST ? "journey-pages.spec.ts" : process.env.WEATHER_PAGES_TEST ? "weather-pages.spec.ts" : process.env.FOLLOW_PAGES_TEST ? "follow-pages.spec.ts" : process.env.OBSERVER_PAGES_TEST ? "observer-pages.spec.ts" : process.env.CLOUD_PAGES_TEST ? "cloud-pages.spec.ts" : ["pages.spec.ts", "sidebar-selection-pages.spec.ts"],
  timeout: process.env.CI ? 180_000 : 45_000,
  expect: { timeout: process.env.CI ? 30_000 : 5_000 },
  use:{baseURL:"http://127.0.0.1:4187/sg-real-time-flights/",viewport:{width:1440,height:900},
    trace: { mode: "retain-on-failure", screenshots: false, snapshots: true },
    launchOptions:{args:["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]}},
  webServer:{command:"npm run preview -- --port 4187 --outDir dist-pages --base /sg-real-time-flights/",
    url:"http://127.0.0.1:4187/sg-real-time-flights/",reuseExistingServer:false},
});
