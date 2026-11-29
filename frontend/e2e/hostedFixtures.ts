import { expect, test as base } from "@playwright/test";
import { mapTile } from "./mapTile";

export const test = base.extend<{ hostedNetwork: void }>({
  hostedNetwork: [async ({ context, baseURL }, use) => {
    if (!process.env.HOSTED_WEATHER_PAGES_TEST) return use();

    const preview = new URL(baseURL!);
    const unexpected = new Set<string>();
    context.on("request", request => {
      const url = new URL(request.url());
      if (url.pathname.startsWith("/api/") && url.origin !== "https://changi-feed.test") {
        unexpected.add(request.url());
      }
    });
    await context.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin === preview.origin && url.pathname.startsWith(preview.pathname)) return route.continue();
      if (url.hostname === "tile.openstreetmap.org" || url.hostname === "tiles.maps.eox.at") {
        return route.fulfill({ contentType: "image/png", body: mapTile });
      }
      if (url.hostname === "fonts.googleapis.com" && url.pathname === "/css2") {
        return route.fulfill({ contentType: "text/css", body: "" });
      }
      unexpected.add(url.href);
      return route.abort();
    });
    await context.routeWebSocket("**/*", socket => {
      unexpected.add(socket.url());
      socket.close();
    });

    await use();
    expect([...unexpected], "Every provider request must be served by a fixture").toEqual([]);
  }, { auto: true }],
});
