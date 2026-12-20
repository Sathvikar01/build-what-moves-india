import { test, expect } from "@playwright/test";

test.use({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  permissions: ["geolocation"],
  geolocation: { latitude: 12.9842, longitude: 77.7388 },
});

test("role access follows the build, and browser profiles never authorize the API", async ({ page }) => {
  await page.goto("/login");
  const testMode = process.env.VMH_BROWSER_TEST === "1" || process.env.VERCEL_ENV === "preview";
  const roles = page.getByRole("heading", { name: "Choose a role" });
  await expect(page.locator(".login-card .brand-mark")).toBeVisible();
  const apple = await page.request.get("/brand.png");
  expect(apple.headers()["content-type"]).toContain("image/png");
  expect(await page.locator('link[rel="icon"][type="image/svg+xml"]').getAttribute("href")).toContain(
    "favicon.svg",
  );
  if (!testMode) {
    await expect(roles).toHaveCount(0);
    await page.evaluate(() => sessionStorage.setItem("vmh.test.role.v1", "browser:bbmp"));
    await page.goto("/bbmp");
    await expect(page).toHaveURL(/login$/);
    return;
  }
  const calls: string[] = [];
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    const path = new URL(r.url()).pathname;
    if (path.startsWith("/api/") && !["/api/streets", "/api/auth/session"].includes(path)) calls.push(path);
  });
  await expect(roles).toBeVisible();
  await page.getByRole("button", { name: /Resident/ }).click();
  await expect(page).toHaveURL(/citizen$/);
  const picker = page.getByLabel("Switch test role");
  await expect(picker).toHaveValue("citizen");
  await page.locator(".location-button").first().click();
  await page.locator(".report-form input[type=file]").setInputFiles("public/mahadevapura.webp");
  await expect(page.getByText("Photo prepared")).toBeVisible();
  await page.locator('input[name="title"]').fill("Check local photo");
  await page.getByTestId("report-submit").click();
  await expect(page.locator(".tracker-list")).toContainText("Check local photo", { timeout: 15000 });
  await page.getByRole("tab", { name: "Quick signal" }).click();
  await page.getByTestId("signal-have-waste").click();
  await expect(page.getByText("Awaiting route").first()).toBeVisible({ timeout: 15000 });
  await picker.selectOption("bbmp");
  await expect(page).toHaveURL(/bbmp$/);
  expect((await page.request.get("/api/state")).status()).toBe(401);
  await page.locator("#tab-priority").click();
  const photo = page.getByRole("img", { name: "Resident submission" });
  await expect(photo).toHaveAttribute("src", /^blob:/);
  await expect.poll(() => photo.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
  await page.locator("#tab-routes").click();
  await page.getByLabel("Vehicle registration").fill("KA01TEST");
  await page.getByLabel("Capacity (L)").fill("2000");
  await page.getByLabel("Use locality coordinates").selectOption("Whitefield");
  await page.getByRole("button", { name: "Assign vehicle" }).click();
  await page.getByTestId("route-reoptimize").click();
  await page.getByTestId("route-publish").click({ timeout: 10000 });
  await expect(page.getByTestId("route-publish")).toHaveText("Published");
  await picker.selectOption("collector");
  await expect(page).toHaveURL(/collector$/);
  await page.reload();
  await expect(picker).toHaveValue("collector");
  await page.getByTestId("collector-acknowledge").click();
  await expect(page.getByTestId("collector-acknowledge")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("collector-arrive").click();
  await page.getByTestId("collector-collect").click();
  await expect(page.getByText("Confirm return to depot")).toBeVisible();
  await picker.selectOption("citizen");
  await expect(page).toHaveURL(/citizen$/);
  await expect(page.getByText("Collected").first()).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(roles).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Clear test data" }).click();
  await expect(page.getByRole("status")).toHaveText("Browser test data cleared.");
  await page.getByRole("button", { name: /Resident/ }).click();
  await expect(page.getByText("No request yet").first()).toBeVisible();
  expect(calls).toEqual([]);
  expect(errors).toEqual([]);
});
