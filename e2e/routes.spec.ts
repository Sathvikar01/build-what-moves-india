import { expect, test } from "@playwright/test";
import type { DemoState } from "../src/domain/types";

test("collector, citizen and dispatch share one street route", async ({ page, request }) => {
  await page.route("https://**/*", (route) => route.abort());
  const headers = { "x-demo-role": "bbmp", "idempotency-key": crypto.randomUUID() };
  const reset = await request.post("/api/demo/reset", { headers });
  expect(reset.ok()).toBeTruthy();
  const state = async (): Promise<DemoState> => (await (await request.get("/api/state", { headers })).json()).data;
  const initial = await state();
  const [pickup, report, blocked] = initial.route.routes[0].stops;
  await page.goto("/collector");
  await page.getByText("Explore demo · Collector", { exact: true }).click();
  const byId = (id: string) => page.getByTestId(id);
  await expect(page.locator(".truck-marker")).toBeVisible();
  await expect(page.locator(".next-stop-card")).toContainText(pickup.label);
  for (const stop of [pickup, report]) {
    await expect(page.locator(".next-stop-card")).toContainText(stop.label);
    await byId("collector-arrive").click();
    await byId("collector-collect").click();
  }
  const panel = page.locator(".proof-panel");
  await expect(panel).toContainText(report.label);
  for (const file of await panel.locator("input[type=file]").all())
    await file.setInputFiles("public/mahadevapura.webp");
  await panel.locator(".proof-grid button").click();
  await panel.locator("input[type=checkbox]").check();
  await byId("proof-submit").click();
  await expect(panel).toHaveCount(0);
  expect((await state()).proofs[0]).toMatchObject({ stopId: report.id, status: "accepted" });
  await page.locator(".collector-actions .danger-text").click();
  await expect.poll(async () => (await state()).dayCycle.blockedWorkIds).toContain(blocked.workId);

  await page.goto("/citizen");
  await byId("signal-outside").click();
  await expect(page.locator(".toast-inline")).toBeVisible();
  await page.getByRole("tab", { name: "Your activity" }).click();
  await byId("confirm-cleaned").click();
  await expect
    .poll(async () => (await state()).reports.find((r) => r.id === report.workId)?.status)
    .toBe("confirmed");

  await page.goto("/bbmp");
  await page.locator("#tab-routes").click();
  await byId("route-reoptimize").click();
  await byId("route-publish").click();
  await expect(byId("route-publish")).toContainText("Published");
  expect((await state()).route.routes[0].stops.map((s) => s.workId)).not.toContain(blocked.workId);
  await page.setViewportSize({ width: 390, height: 844 });
  await byId("route-replay").click();
  const truck = page.locator(".truck-marker");
  const position = await truck.getAttribute("style");
  await expect.poll(() => truck.getAttribute("style")).not.toBe(position);
  await page.getByText("Stop replay").click();
  await expect(byId("route-replay")).toBeVisible();
  await expect(page.locator(".sync-error")).toHaveCount(0);
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(390);
});
