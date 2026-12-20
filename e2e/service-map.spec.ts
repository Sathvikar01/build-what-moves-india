import { expect, test, type Locator } from "@playwright/test";

const tiles = "https://tile.openstreetmap.org/**";

async function expectDecoded(image: Locator) {
  await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBeGreaterThan(0);
}

test.describe("mobile public coverage", () => {
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });

  test("can find and explore the map without a session, street API or remote tiles", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    await page.route("**/api/streets", (route) => route.abort());
    await page.route(tiles, (route) => route.abort());
    await page.goto("/");
    const map = page.locator("#collection .service-map");
    await expect(map).toBeInViewport();
    await page.locator(".hero-actions").getByRole("link", { name: "View map" }).click();
    await expect(page).toHaveURL(/#collection$/);
    await expect(map).toBeInViewport({ ratio: 0.95 });
    const roads = map.locator("img.leaflet-image-layer");
    await expectDecoded(roads);
    await expect(map.locator(".service-pin")).toHaveCount(8);
    const width = (await roads.boundingBox())!.width;
    const menu = map.getByLabel("Find a locality");
    await menu.selectOption({ label: "Whitefield" });
    await expect.poll(async () => (await roads.boundingBox())!.width).toBeGreaterThan(width * 2);
    await expect(map.locator('[title="Whitefield"]')).toBeInViewport();
    await map.getByRole("button", { name: "Fit map" }).click();
    await expect(menu).toHaveValue("");
    await expect.poll(async () => (await roads.boundingBox())!.width).toBeCloseTo(width, 0);
    await expect(map.locator('[title="Bellanduru"]')).toBeInViewport();
    expect(errors).toEqual([]);
  });

  test("direct link shows local streets before JavaScript runs", async ({ browser, baseURL }) => {
    const page = await browser.newPage({
      baseURL,
      javaScriptEnabled: false,
      viewport: { width: 390, height: 844 },
    });
    await page.goto("/#collection");
    const image = page.getByRole("img", { name: /Street map of Mahadevapura/ });
    await expect(image).toBeInViewport({ ratio: 0.95 });
    await expectDecoded(image);
    const svg = await page.request.get("/service-area.svg");
    expect(svg.headers()["content-type"]).toContain("image/svg+xml");
    const markup = await svg.text();
    // Some streets cross the extract boundary and begin at negative coordinates.
    expect(markup.match(/M-?\d+,-?\d+/g)?.length).toBeGreaterThan(1000);
    expect(markup).toContain("Whitefield");
    await page.close();
  });
});

test("desktop user keeps a usable map when tiles stop loading after zoom", async ({ page }) => {
  let offline = false;
  await page.route(tiles, (route) =>
    offline
      ? route.abort()
      : route.fulfill({
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#eceded"/></svg>',
        }),
  );
  await page.goto("/#collection");
  const map = page.locator("#collection .service-map");
  await expect(map.locator(".leaflet-tile-loaded").first()).toBeVisible();
  offline = true;
  await map.getByRole("button", { name: "Zoom in" }).click();
  await expect(map.locator(".leaflet-tile")).toHaveCount(0);
  await expectDecoded(map.locator("img.leaflet-image-layer"));
  await map.getByRole("button", { name: "Fit map" }).click();
  await expect(map.locator('[title="Hoodi"]')).toBeInViewport();
});
