import {defineConfig, devices} from "@playwright/test";

const hostedWeather = Boolean(process.env.HOSTED_WEATHER_PAGES_TEST);
const liveCabin = Boolean(process.env.LIVE_CABIN_PAGES_TEST);
const previewPort = liveCabin ? 4177 : 4187;
const previewUrl = `http://127.0.0.1:${previewPort}/sg-real-time-flights/`;
const chromium = {
  viewport: { width: 1440, height: 900 },
  launchOptions: { args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
};

export default defineConfig({
  testDir:"./e2e",
  testMatch: liveCabin ? "live-cabin-pages.spec.ts"
    : hostedWeather ? ["malaysia-pages.spec.ts", "weather-pages.spec.ts", "cloud-pages.spec.ts", "verified-cabin-pages.spec.ts"]
    : process.env.MALAYSIA_PAGES_TEST ? "malaysia-pages.spec.ts"
    : process.env.JOURNEY_PAGES_TEST ? "journey-pages.spec.ts"
    : process.env.WEATHER_PAGES_TEST ? "weather-pages.spec.ts"
    : process.env.FOLLOW_PAGES_TEST ? "follow-pages.spec.ts"
    : process.env.OBSERVER_PAGES_TEST ? "observer-pages.spec.ts"
    : process.env.CLOUD_PAGES_TEST ? "cloud-pages.spec.ts" : ["pages.spec.ts", "sidebar-selection-pages.spec.ts", "cabin-pages.spec.ts"],
  timeout: process.env.CI ? 180_000 : 45_000,
  expect: { timeout: process.env.CI ? 30_000 : 5_000 },
  forbidOnly: hostedWeather,
  workers: hostedWeather ? 1 : undefined,
  projects: hostedWeather ? [
    { name: "chromium", grep: /@hosted-weather|@passenger-search|@share-aircraft|@changi-traffic|@verified-cabin/, use: chromium },
    { name: "webkit-touch", grep: /@touch-weather/, use: devices["iPhone 13"] },
  ] : undefined,
  use:{baseURL:previewUrl,
    trace: { mode: "retain-on-failure", screenshots: false, snapshots: true },
    ...(hostedWeather ? { serviceWorkers: "block" } : chromium),
  },
  webServer:{command:`npm run preview -- --port ${previewPort} --outDir dist-pages --base /sg-real-time-flights/`,
    url:previewUrl,reuseExistingServer:false},
});
