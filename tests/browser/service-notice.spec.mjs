import { expect, test } from "@playwright/test";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;

async function mockRequests(page) {
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== "http://localhost:3000") {
      await route.fulfill({ json: [], headers: { "access-control-allow-origin": "*" } });
    } else if (url.pathname === "/api/site-status") {
      await route.fulfill({ json: { maintenanceNotice: "Test service notice" } });
    } else if (url.pathname.startsWith("/api/")) {
      await route.fulfill({ json: {} });
    } else {
      await route.continue();
    }
  });
}

test("the notice is absent and not requested for logged-out visitors", async ({ page }) => {
  await mockRequests(page);
  let statusRequests = 0;
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/site-status") statusRequests++;
  });
  await page.goto("/faq");
  await expect(page.getByRole("heading", { name: "Frequently asked questions" })).toBeVisible();
  await expect(page.locator('[aria-label="Public site navigation"]')).toBeVisible();
  await page.waitForTimeout(1000);
  await expect(page.locator("[data-site-status]")).toHaveCount(0);
  expect(statusRequests).toBe(0);
});

test("the notice stays hidden during a slow page load, then reappears without moving", async ({ page }) => {
  if (!supabaseUrl) throw new Error("NEXT_PUBLIC_SUPABASE_URL must be configured in .env.local");
  const project = new URL(supabaseUrl).hostname.split(".")[0];
  const user = { id: "00000000-0000-4000-8000-000000000001", aud: "authenticated", role: "authenticated" };
  await page.addInitScript(({ key, user }) => {
    localStorage.setItem(key, JSON.stringify({
      access_token: "test-access-token",
      refresh_token: "test-refresh-token",
      token_type: "bearer",
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      expires_in: 3600,
      user,
    }));
  }, { key: `sb-${project}-auth-token`, user });
  await mockRequests(page);
  let release;
  let markBlocked;
  const blocked = new Promise((resolve) => { release = resolve; });
  const batchRequested = new Promise((resolve) => { markBlocked = resolve; });
  await page.route("**/rest/v1/batches?*", async (route) => {
    markBlocked();
    await blocked;
    await route.fulfill({ json: [], headers: { "access-control-allow-origin": "*" } });
  });
  try {
    await page.goto("/faq");
    const notice = page.locator("[data-site-status]");
    await expect(notice).toBeVisible();
    const top = await notice.evaluate((element) => element.getBoundingClientRect().top);
    await page.getByRole("button", { name: "Open navigation menu" }).click();
    await page.getByRole("link", { name: "Batch history", exact: true }).click();
    await batchRequested;
    await expect(page.locator("#main-content [data-page-loading]")).toBeVisible();
    await expect(notice).toBeHidden();
    expect(await notice.evaluate((element) => element.getBoundingClientRect().top)).toBe(top);
    release();
    await expect(page.locator("#main-content [data-page-loading]")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Batch history", exact: true })).toBeVisible();
    await expect(page.getByText("Batch history could not be loaded.")).toHaveCount(0);
    await expect(notice).toBeVisible();
    expect(await notice.evaluate((element) => element.getBoundingClientRect().top)).toBe(top);
  } finally {
    release();
  }
});
