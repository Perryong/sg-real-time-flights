import { expect, test, type Locator, type Page } from "@playwright/test";
import { stubMapTiles } from "./mapTile";

async function activate(button: Locator, phone: boolean) {
  if (phone) await button.tap();
  else await button.click();
}

async function openCabin(page: Page, phone: boolean) {
  await stubMapTiles(page);
  await page.goto("./");
  await activate(page.getByRole("button", { name: "Demo", exact: true }), phone);
  const traffic = page.getByRole("region", { name: "Aircraft list" });
  if (!(await traffic.isVisible())) {
    await activate(page.getByRole("group", { name: "Map panels" }).getByRole("button", { name: "Traffic", exact: true }), phone);
  }
  await activate(traffic.getByRole("button", { name: "Select SYN 103", exact: true }), phone);
  const details = page.getByRole("region", { name: "Selected aircraft details" });
  await expect(details.getByRole("heading", { name: "SYN 103" })).toBeVisible();
  const trigger = details.getByRole("button", { name: "Explore cabin", exact: true });
  await activate(trigger, phone);
  const dialog = page.getByRole("dialog", { name: "Example cabin" });
  await expect(dialog).toBeVisible();
  return { details, dialog, trigger };
}

async function scenePixels(page: Page, canvas: Locator) {
  const clip = (await canvas.boundingBox())!;
  const png = await page.screenshot({ clip, scale: "css", timeout: 15_000 });
  return page.evaluate(async (base64) => {
    const image = await createImageBitmap(await (await fetch("data:image/png;base64," + base64)).blob());
    const context = new OffscreenCanvas(64, 40).getContext("2d")!;
    context.drawImage(image, 0, 0, 64, 40);
    image.close();
    return Array.from(context.getImageData(0, 0, 64, 40).data);
  }, png.toString("base64"));
}

function sceneDifference(first: number[], second: number[]) {
  let changed = 0;
  for (let i = 0; i < first.length; i += 4) {
    const delta = Math.abs(first[i] - second[i]) + Math.abs(first[i + 1] - second[i + 1]) + Math.abs(first[i + 2] - second[i + 2]);
    if (delta > 40) changed++;
  }
  return changed / (first.length / 4);
}

function sceneColors(pixels: number[]) {
  const colors = new Set<string>();
  for (let i = 0; i < pixels.length; i += 4) {
    colors.add([pixels[i], pixels[i + 1], pixels[i + 2]].map(channel => Math.floor(channel / 16)).join(","));
  }
  return colors.size;
}

async function waitForScene(page: Page, canvas: Locator, passes: (pixels: number[]) => boolean, message: string) {
  let pixels: number[] = [];
  await expect.poll(async () => {
    pixels = await scenePixels(page, canvas);
    return passes(pixels);
  }, { timeout: 20_000, message }).toBe(true);
  return pixels;
}

async function dragView(page: Page, viewport: Locator, phone: boolean) {
  const view = (await viewport.boundingBox())!;
  const start = { x: view.x + view.width * 0.65, y: view.y + view.height * 0.50 };
  const distance = view.width * 0.24;
  if (!phone) {
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x - distance, start.y + 20, { steps: 6 });
    await page.mouse.up();
    return;
  }
  const session = await page.context().newCDPSession(page);
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [start] });
  for (let step = 1; step <= 6; step++) {
    const point = { x: start.x - distance * step / 6, y: start.y + 20 * step / 6 };
    await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point] });
  }
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await session.detach();
}

for (const [device, width, height] of [["desktop", 1440, 900], ["phone", 390, 844]] as const) {
  const phone = device === "phone";
  test.describe(device, () => {
    test.use({ viewport: { width, height }, hasTouch: phone, isMobile: phone, reducedMotion: "reduce" });

    test("opens a seat map and looks around from three cabin seats", async ({ page }, testInfo) => {
      test.setTimeout(process.env.CI ? 180_000 : 120_000);
      const { details, dialog, trigger } = await openCabin(page, phone);
      const seat = (id: string) => dialog.getByRole("button", { name: new RegExp("^" + id + "\\b") });
      const preview = (id: string) => dialog.getByRole("button", { name: "Preview from " + id, exact: true });
      const windowView = dialog.getByRole("button", { name: "Look toward window", exact: true });
      const back = dialog.getByRole("button", { name: "Back to seat map", exact: true });
      const reset = dialog.getByRole("button", { name: "Reset view", exact: true });
      const map = dialog.getByRole("region", { name: "Seat map", exact: true });
      const view = dialog.getByRole("region", { name: "Cabin view", exact: true });
      const canvas = dialog.locator("canvas");

      await activate(seat("12A"), phone);
      await expect(seat("12A")).toHaveAttribute("aria-pressed", "true");
      await expect(dialog.getByText(/Wing rows/)).toBeVisible();
      await expect(dialog.getByText(/Left window.*Over the wing/)).toBeVisible();
      if (!phone) {
        await seat("12A").press("ArrowRight");
        await expect(seat("12B")).toBeFocused();
        await expect(seat("12B")).toHaveAttribute("aria-pressed", "true");
        await seat("12B").press("ArrowLeft");
        await expect(seat("12A")).toBeFocused();
      }
      await expect(preview("12A")).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath(`cabin-${device}-map.png`) });
      if (phone) await map.evaluate(element => element.scrollBy(0, 60));
      const mapScroll = await map.evaluate(element => element.scrollTop);
      await activate(preview("12A"), phone);
      await expect(dialog.getByRole("heading", { name: "Example cabin · Seat 12A" })).toBeVisible();
      await expect(dialog.getByText("Illustrative cabin and scenery", { exact: true })).toBeVisible();
      await expect(canvas).toBeVisible();
      await expect(windowView).toBeEnabled({ timeout: 20_000 });
      const forward = await waitForScene(page, canvas, pixels => sceneColors(pixels) > 8, "The cabin renders instead of a blank canvas");
      await dragView(page, view, phone);
      await waitForScene(page, canvas, pixels => sceneDifference(forward, pixels) > 0.04, "Dragging changes the 3D view");
      await activate(reset, phone);
      await waitForScene(page, canvas, pixels => sceneDifference(forward, pixels) < 0.015, "Reset restores the forward view");
      if (!phone) {
        await view.press("ArrowRight");
        await waitForScene(page, canvas, pixels => sceneDifference(forward, pixels) > 0.015, "Arrow keys change the 3D view");
      }
      await activate(windowView, phone);
      const leftWindow = await waitForScene(page, canvas, pixels => sceneDifference(forward, pixels) > 0.15, "12A changes from the forward view to the left window");
      await page.screenshot({ path: testInfo.outputPath(`cabin-${device}-window.png`) });

      if (phone) {
        await activate(back, phone);
        await expect(seat("12A")).toHaveAttribute("aria-pressed", "true");
        await expect.poll(() => map.evaluate(element => element.scrollTop)).toBe(mapScroll);
      } else {
        await expect(seat("12A")).toBeVisible();
      }
      await activate(seat("12F"), phone);
      await expect(dialog.getByText(/Right window.*Over the wing/)).toBeVisible();
      if (phone) await activate(preview("12F"), phone);
      await expect(dialog.getByRole("heading", { name: "Example cabin · Seat 12F" })).toBeVisible();
      const rightForward = await waitForScene(page, canvas, pixels => sceneDifference(leftWindow, pixels) > 0.15, "Changing seats starts 12F facing forward");
      await activate(windowView, phone);
      const rightWindow = await waitForScene(page, canvas, pixels =>
        sceneDifference(rightForward, pixels) > 0.15 && sceneDifference(leftWindow, pixels) > 0.04,
      "12F shows a different window from 12A");

      if (phone) await activate(back, phone);
      await activate(seat("12C"), phone);
      await expect(dialog.getByText(/Aisle.*Over the wing/)).toBeVisible();
      if (phone) await activate(preview("12C"), phone);
      await expect(dialog.getByRole("heading", { name: "Example cabin · Seat 12C" })).toBeVisible();
      await activate(windowView, phone);
      await waitForScene(page, canvas, pixels =>
        sceneDifference(rightWindow, pixels) > 0.08 && sceneDifference(leftWindow, pixels) > 0.08,
      "12C renders a different seated view from both window seats");

      if (phone) {
        await activate(dialog.getByRole("button", { name: "Close cabin", exact: true }), phone);
      } else {
        await windowView.focus();
        await canvas.evaluate((element: HTMLCanvasElement) => {
          const context = element.getContext("webgl2");
          const recovery = context?.getExtension("WEBGL_lose_context");
          if (!recovery) throw new Error("The test browser cannot simulate WebGL context loss");
          recovery.loseContext();
        });
        await expect(dialog.getByText("3D preview unavailable", { exact: true })).toBeVisible();
        await expect(view).toBeFocused();
        await expect(seat("12C")).toHaveAttribute("aria-pressed", "true");
        await page.keyboard.press("Escape");
      }
      await expect(dialog).toBeHidden();
      await expect(trigger).toBeFocused();
      await expect(details.getByRole("heading", { name: "SYN 103" })).toBeVisible();
      await activate(trigger, phone);
      await expect(seat("12A")).toHaveAttribute("aria-pressed", "true");
      await expect(seat("12C")).toHaveAttribute("aria-pressed", "false");
      await expect(canvas).toHaveCount(0);
      if (phone) {
        await page.setViewportSize({ width: 844, height: 390 });
        await activate(preview("12A"), phone);
        await expect(view).toBeVisible();
        await expect(map).toBeHidden();
        await expect(windowView).toBeInViewport();
        await expect(back).toBeInViewport();
      }
    });
  });
}

test("keeps the seat map when WebGL is unavailable", async ({ page }) => {
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...args: unknown[]) {
      if (kind.startsWith("webgl")) return null;
      return Reflect.apply(getContext, this, [kind, ...args]);
    } as typeof getContext;
  });
  const { dialog } = await openCabin(page, false);
  const seat = dialog.getByRole("button", { name: /^12A\b/ });
  await seat.click();
  await dialog.getByRole("button", { name: "Preview from 12A", exact: true }).click();
  await expect(dialog.getByText("3D preview unavailable", { exact: true })).toBeVisible();
  await expect(seat).toHaveAttribute("aria-pressed", "true");
  await dialog.getByRole("button", { name: /^12F\b/ }).click();
  await expect(dialog.getByRole("button", { name: /^12F\b/ })).toHaveAttribute("aria-pressed", "true");
});
