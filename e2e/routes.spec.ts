import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { readFileSync } from "node:fs";
import type { Operations } from "../src/domain/operations";
const origin = "http://127.0.0.1:3140";
const depot = { lat: 12.9685, lng: 77.7358 },
  site = { lat: 12.9842, lng: 77.7388 };
const credentials = (username: string) => ({ username, password: "test-only-random-credentials" });
function post(page: Page, path: string, data: unknown, key: string = crypto.randomUUID()) {
  return page.request.post("/api/" + path, { data, headers: { origin, "idempotency-key": key } });
}
async function send(page: Page, path: string, data: unknown) {
  const r = await post(page, path, data);
  expect(r.ok(), path + " " + (await r.text())).toBe(true);
  return (await r.json()).data;
}
async function upload(page: Page, path: string) {
  const r = await page.request.post("/api/uploads", {
    headers: { origin, "idempotency-key": crypto.randomUUID() },
    multipart: {
      photo: {
        name: path,
        mimeType: path.endsWith("png") ? "image/png" : "image/webp",
        buffer: readFileSync("public/" + path),
      },
    },
  });
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()).data.assetId;
}
async function state(page: Page): Promise<Operations> {
  const r = await page.request.get("/api/state");
  expect(r.ok()).toBe(true);
  return (await r.json()).data;
}
// Compare the visible SVG route centerline against the street canvas in
// screen coordinates. This catches mismatched zoom and pan transforms.
async function alignment(page: Page) {
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const canvas = document.querySelector<HTMLCanvasElement>(".leaflet-map canvas");
          const road = canvas?.getContext("2d");
          const path = document.querySelector<SVGPathElement>('path[stroke="#2046dd"]');
          if (!canvas || !road || !path || !path.getTotalLength()) return 0;
          const frame = canvas.getBoundingClientRect(),
            view = canvas.closest(".leaflet-map")!.getBoundingClientRect();
          let seen = 0,
            hits = 0;
          for (let d = 0; d < path.getTotalLength(); d += 5) {
            const p = path.getPointAtLength(d).matrixTransform(path.getScreenCTM()!);
            if (p.x < view.left + 3 || p.x > view.right - 3 || p.y < view.top + 3 || p.y > view.bottom - 3)
              continue;
            const x = ((p.x - frame.x) * canvas.width) / frame.width,
              y = ((p.y - frame.y) * canvas.height) / frame.height;
            seen++;
            if (road.getImageData(x - 1, y - 1, 3, 3).data.some((v, i) => i % 4 === 3 && v > 20)) hits++;
          }
          return seen >= 4 ? hits / seen : 0;
        }),
      { timeout: 8000 },
    )
    .toBeGreaterThan(0.99);
}
test("production dispatch, GPS, evidence, permissions, and map alignment", async ({ page, browser }) => {
  test.setTimeout(90000);
  const url = new URL(process.env.DATABASE_URL ?? "http://invalid");
  if (!["127.0.0.1", "localhost"].includes(url.hostname) || !/^\/vmh_e2e_\w+$/.test(url.pathname))
    throw Error("Use a new local vmh_e2e_* database.");
  expect((await page.request.get("/api/health")).status()).toBe(200);
  const db = new Client({ connectionString: url.href });
  await db.connect();
  expect((await db.query("SELECT count(*) FROM vmh.accounts")).rows[0].count).toBe("0");
  const ops = await browser.newPage({ baseURL: origin, deviceScaleFactor: 2 }),
    driver = await browser.newPage({ baseURL: origin }),
    other = await browser.newPage({ baseURL: origin });
  const errors: string[] = [];
  for (const p of [page, ops, driver, other]) p.on("pageerror", (e) => errors.push(e.message));
  expect((await page.request.get("/api/state")).status()).toBe(401);
  expect((await page.request.get("/api/demo/reset")).status()).toBe(404);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("https://tile.openstreetmap.org/**", (route) => route.abort());
  await page.goto("/");
  await expect(page.locator("footer")).toContainText("Service & privacy");
  await expect(page.locator("body")).not.toContainText(/demo|synthetic/i);
  await expect(page.locator(".street-label").first()).toBeAttached();
  await page.goto("/login");
  await page.getByText("Create resident account").click();
  await page.getByLabel("Username").fill("resident");
  await page.getByLabel("Password").fill(credentials("").password);
  await page.getByRole("button", { name: "Create resident account" }).click();
  await expect(page).toHaveURL(/citizen$/);
  expect((await post(page, "routing/optimize", {})).status()).toBe(403);
  expect((await page.request.post("/api/signals", { data: {} })).status()).toBe(403);
  await send(other, "auth/register", credentials("second"));
  for (const [client, role] of [
    [ops, "bbmp"],
    [driver, "collector"],
  ] as const) {
    const account = await send(client, "auth/register", credentials(role));
    expect(account.role).toBe("citizen");
    await db.query("UPDATE vmh.accounts SET role=$1 WHERE id=$2", [role, account.id]);
    await send(client, "auth/login", credentials(role));
  }
  const backup = await browser.newPage({ baseURL: origin });
  const backupUser = await send(backup, "auth/register", credentials("backup"));
  await db.query("UPDATE vmh.accounts SET role='collector' WHERE id=$1", [backupUser.id]);
  await send(backup, "auth/login", credentials("backup"));
  await db.end();
  expect((await state(ops)).vehicles).toEqual([]);
  expect((await state(driver)).route.id).toBe("");
  const asset = await upload(page, "mahadevapura.webp");
  const data = {
    title: "Waste near gate",
    location: site,
    category: "mixed",
    hygiene: "moderate",
    obstruction: "partial",
    photoAssetId: asset,
  };
  const responses = await Promise.all([
    post(page, "reports", data, "same-request"),
    post(page, "reports", data, "same-request"),
  ]);
  expect(responses[0].ok(), await responses[0].text()).toBe(true);
  expect(await responses[0].json()).toEqual(await responses[1].json());
  expect((await state(other)).reports).toHaveLength(0);
  expect((await other.request.get("/api/uploads/" + asset)).status()).toBe(404);
  expect((await ops.request.get("/api/uploads/" + asset)).status()).toBe(200);
  const id = (await state(ops)).reports[0].id;
  await ops.goto("/bbmp");
  await ops.getByRole("tab", { name: "Priority queue" }).click();
  await ops.getByLabel("Estimated volume").fill("120");
  await ops.getByRole("checkbox").check();
  await ops.getByText("Approve for routing").click();
  await expect(ops.getByText("Approve for routing")).toHaveCount(0);
  await ops.getByRole("tab", { name: "Vehicle routes" }).click();
  for (const [name, value] of Object.entries({
    collector: "collector",
    capacity: "1000",
    label: "KA-Test",
    lat: depot.lat,
    lng: depot.lng,
  }))
    await ops.locator('input[name="' + name + '"]').fill(String(value));
  await ops.getByText("Assign vehicle", { exact: true }).click();
  await ops.getByTestId("route-reoptimize").click();
  await expect(ops.getByTestId("route-publish")).toBeEnabled();
  await alignment(ops);
  await ops.getByTestId("route-publish").click();
  await expect(ops.getByTestId("route-publish")).toHaveText("Published");
  const { route } = await state(driver),
    routeId = route.id,
    stop = route.routes[0].stops[0];
  expect(stop.volumeLitres).toBe(120);
  expect((await state(page)).route.roadPath).toHaveLength(0);
  expect((await post(ops, "routing/optimize", {})).status()).toBe(409);
  await ops.getByLabel("Follow truck").click();
  await alignment(ops);
  for (let i = 0; i < 3; i++) await ops.locator(".leaflet-control-zoom-in").click();
  await alignment(ops);
  const box = (await ops.locator(".leaflet-map").boundingBox())!;
  const x = box.x + box.width / 2 + 50,
    y = box.y + box.height / 2;
  await ops.mouse.move(x, y);
  await ops.mouse.down();
  await ops.mouse.move(x - 60, y + 30, { steps: 10 });
  await ops.mouse.up();
  await ops.mouse.wheel(0, 100);
  await ops.waitForTimeout(550);
  await alignment(ops);
  await ops.getByLabel("Fit map").click();
  await alignment(ops);
  await driver.goto("/collector");
  await driver.context().grantPermissions(["geolocation"]);
  await driver.context().setGeolocation({ latitude: site.lat, longitude: site.lng });
  await driver.getByTestId("collector-acknowledge").click();
  await expect(driver.getByTestId("collector-acknowledge")).toBeDisabled();
  await driver.context().setGeolocation({ latitude: depot.lat, longitude: depot.lng });
  const fix = driver.waitForResponse((r) => r.url().endsWith("/api/collector/location"));
  await driver.getByText("Share GPS until arrival").click();
  expect((await fix).ok()).toBe(true);
  await driver.getByText("Stop sharing GPS").click();
  await driver.context().setGeolocation({ latitude: site.lat, longitude: site.lng });
  expect(
    (
      await post(driver, "collector/stops/" + stop.id + "/action", {
        action: "arrived",
        routeId,
        location: depot,
      })
    ).status(),
  ).toBe(422);
  await driver.getByTestId("collector-arrive").click();
  await driver.getByText("Record collection").click();
  await expect(driver.getByText("Before photo")).toBeVisible();
  expect((await post(driver, "collector/finish", { routeId, location: depot })).status()).toBe(409);
  const beforeAssetId = await upload(driver, "mahadevapura.webp"),
    afterAssetId = await upload(driver, "og.png");
  const evidence = {
    routeId,
    beforeAssetId,
    afterAssetId,
    gps: site,
    gpsMode: "captured",
    checklist: { segregated: true, areaSwept: true, accessClear: true },
  };
  expect(
    (
      await post(driver, "collector/stops/" + stop.id + "/proof", {
        ...evidence,
        afterAssetId: beforeAssetId,
      })
    ).status(),
  ).toBe(409);
  await send(driver, "collector/stops/" + stop.id + "/proof", evidence);
  expect((await page.request.get("/api/uploads/" + afterAssetId)).status()).toBe(200);
  await send(page, "reports/" + id + "/confirmation", { outcome: "cleaned" });
  await send(driver, "collector/finish", { routeId, location: depot });
  expect((await state(page)).reports[0].status).toBe("confirmed");
  expect((await state(driver)).vehicles).toEqual([]);
  await page.context().grantPermissions(["geolocation"]);
  await page.context().setGeolocation({ latitude: site.lat, longitude: site.lng });
  await page.getByText("Capture my location").first().click();
  await page.getByTestId("signal-have-waste").click();
  await expect(page.getByText("Awaiting route")).toBeVisible();
  await send(ops, "routing/optimize", {});
  const next = (await state(ops)).route;
  await send(ops, "routing/publish", { version: next.version });
  expect((await state(page)).pickup?.etaMinutes).toBeGreaterThan(0);
  await send(driver, "collector/stops/" + next.routes[0].stops[0].id + "/action", {
    action: "blocked",
    routeId: next.id,
  });
  await send(driver, "collector/finish", { routeId: next.id, location: depot });
  expect((await state(page)).pickup?.status).toBe("queued");
  await send(ops, "dispatch/bin", { label: "Market", capacity: 200, location: site, fill: 100 });
  await send(ops, "routing/optimize", {});
  const bins = (await state(ops)).route;
  expect(bins.routes[0].stops[0].kind).toBe("bin");
  expect((await post(ops, "routing/publish", { version: next.version })).status()).toBe(409);
  await send(ops, "routing/publish", { version: bins.version });
  await send(ops, "dispatch/transfer", { collector: "backup", routeId: bins.id });
  expect((await state(driver)).vehicles).toEqual([]);
  expect((await driver.request.get("/api/uploads/" + afterAssetId)).status()).toBe(404);
  expect((await post(driver, "collector/location", { routeId: bins.id, location: depot })).status()).toBe(
    403,
  );
  const transfer = (await state(backup)).route;
  expect(transfer.id).not.toBe(bins.id);
  for (const item of transfer.routes[0].stops) {
    const target = "collector/stops/" + item.id + "/action";
    await send(backup, target, { action: "arrived", routeId: transfer.id, location: site });
    await send(backup, target, { action: "collected", routeId: transfer.id });
  }
  await send(backup, "collector/finish", { routeId: transfer.id, location: depot });
  expect((await state(ops)).bins[0].fillPercent).toBe(0);
  expect((await state(page)).pickup?.status).toBe("collected");
  await send(page, "auth/logout", {});
  expect((await page.request.get("/api/state")).status()).toBe(401);
  expect(errors).toEqual([]);
  await Promise.all([backup.close(), ops.close(), driver.close(), other.close()]);
});
