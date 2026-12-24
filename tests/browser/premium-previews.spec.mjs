import { expect, test } from "@playwright/test";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });

async function mockSignedInUser(page, language = "en") {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!supabaseUrl) throw new Error("NEXT_PUBLIC_SUPABASE_URL must be configured in .env.local");
  const supabase = new URL(supabaseUrl);
  const user = { id: "00000000-0000-4000-8000-000000000001", aud: "authenticated", role: "authenticated" };

  await page.addInitScript(({ key, user, language }) => {
    localStorage.setItem(key, JSON.stringify({
      access_token: "test-access-token",
      refresh_token: "test-refresh-token",
      token_type: "bearer",
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user,
    }));
    localStorage.setItem(`batchlog-language:${user.id}`, language);
  }, { key: `sb-${supabase.hostname.split(".")[0]}-auth-token`, user, language });

  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === supabase.origin) {
      const json = url.pathname === "/rest/v1/profiles" && url.searchParams.get("select") === "preferred_language"
        ? [{ preferred_language: language }]
        : [];
      return route.fulfill({ json, headers: { "access-control-allow-origin": "*" } });
    }
    if (url.origin !== "http://localhost:3000") return route.abort();
    if (url.pathname.startsWith("/api/")) return route.fulfill({ json: {} });
    return route.continue();
  });
}

test("the free shopping list demonstrates inventory deductions and checkout without using account data", async ({ page }) => {
  await mockSignedInUser(page);
  await page.route("**/api/shopping-list", (route) => route.fulfill({ status: 403, json: {} }));
  const accountRequests = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (["/rest/v1/recipes", "/rest/v1/inventory_items"].includes(pathname) ||
      (pathname === "/api/shopping-list" && request.method() !== "GET")) accountRequests.push(pathname);
  });

  await page.goto("/shopping-list");
  const preview = page.getByRole("region", { name: "Preview", exact: true });
  await expect(preview.getByText("Example data")).toBeVisible();
  await expect(preview.getByText("Sample inventory")).toBeVisible();
  await expect(preview.getByRole("heading", { name: "To buy" })).toBeVisible();
  await expect(preview.getByRole("heading", { name: "In your basket" })).toBeVisible();
  await preview.getByRole("combobox", { name: "Choose recipe" }).selectOption({ label: "Sunset Pale Ale · Beer" });
  await preview.getByRole("button", { name: "Add all ingredients" }).click();
  const malt = preview.getByRole("checkbox", { name: "Check off Maris Otter" });
  await expect(malt.locator("..").getByText("4 kg", { exact: true })).toBeVisible();
  await expect(preview.getByRole("checkbox", { name: "Check off Citra" }).locator("..").getByText("60 g", { exact: true })).toBeVisible();
  await preview.getByRole("checkbox", { name: "Subtract what I have in inventory" }).check();
  await expect(malt.locator("..").getByText("1 kg · 3 kg in stock", { exact: true })).toBeVisible();
  await expect(preview.getByRole("checkbox", { name: "Check off Citra" }).locator("..").getByText("40 g · 20 g in stock", { exact: true })).toBeVisible();
  await preview.getByRole("combobox", { name: "Choose recipe" }).selectOption({ label: "Midnight Porter · Beer" });
  await preview.getByRole("button", { name: "Add all ingredients" }).click();
  await expect(malt.locator("..").getByText("5.5 kg · 3 kg in stock", { exact: true })).toBeVisible();
  await malt.click();
  await expect(preview.getByRole("checkbox", { name: "Uncheck Maris Otter" })).toBeChecked();
  await preview.getByRole("textbox", { name: "Item name" }).fill("Bottle caps");
  await preview.getByRole("button", { name: "Add", exact: true }).click();
  await expect(preview.getByRole("checkbox", { name: "Check off Bottle caps" })).toBeVisible();
  await page.reload();
  await expect(preview.getByRole("checkbox", { name: "Check off Star San" })).toBeVisible();
  await expect(preview.getByText("Bottle caps", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Explore Premium" })).toHaveAttribute("href", "/premium");
  expect(accountRequests).toEqual([]);
});

test("free brewing insights let users explore localized sample analytics without exporting or opening real batches", async ({ page }) => {
  await mockSignedInUser(page, "nb");
  await page.route("**/api/brew-insights", (route) => route.fulfill({ status: 403, json: {} }));

  await page.goto("/brew-insights");
  const preview = page.getByRole("region", { name: "Forhåndsvisning", exact: true });
  await expect(preview.getByText("Eksempeldata")).toBeVisible();
  const chart = preview.getByRole("img", { name: /^Ferdige batcher per måned:/ });
  await expect(chart).toBeVisible();
  const chartBeforeFilter = await chart.getAttribute("aria-label");
  await expect(preview.getByRole("rowheader", { name: "ABV · mål" })).toBeVisible();
  await expect(preview.getByRole("columnheader", { name: "Midnight Porter" })).toBeVisible();
  await expect(preview.getByRole("heading", { name: "Etter bryggtype" })).toBeVisible();

  await preview.getByRole("button", { name: "Sider", exact: true }).click();
  await expect(chart).not.toHaveAttribute("aria-label", chartBeforeFilter);
  const summary = preview.getByRole("region", { name: "Bryggeoppsummering" });
  await expect(summary.getByText("Registrerte batcher").locator("..").getByText("3", { exact: true })).toBeVisible();
  const secondBatch = preview.getByRole("combobox", { name: "Batch 2" });
  const ciderId = await secondBatch.locator("option").filter({ hasText: "Orchard Dry Cider" }).getAttribute("value");
  await secondBatch.selectOption(ciderId);
  await expect(preview.getByRole("columnheader", { name: "Orchard Dry Cider" })).toBeVisible();
  await expect(page.getByRole("button", { name: /CSV/ })).toHaveCount(0);
  await expect(preview.locator('a[href^="/brew-insights/"]')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
});

test("premium pages still render account data and controls instead of previews", async ({ page }) => {
  await mockSignedInUser(page);
  const item = { id: "test-malt", recipe_id: null, name: "Test malt", amount: 2, unit: "kg", is_checked: false };
  await page.route("**/api/shopping-list", (route) => route.fulfill({ json: { items: [item] } }));
  await page.route("**/api/brew-insights", (route) => route.fulfill({ json: {
    batches: [{ id: "test-batch", name: "Test brew", type: "Beer", status: "finished", og: 1.050, fg: 1.010 }],
  } }));

  await page.goto("/shopping-list");
  const update = page.waitForRequest((request) => request.method() === "PATCH" && new URL(request.url()).pathname === "/api/shopping-list");
  await page.getByRole("checkbox", { name: "Check off Test malt" }).click();
  expect((await update).postDataJSON()).toEqual({ id: item.id, is_checked: true });
  await expect(page.getByRole("checkbox", { name: "Uncheck Test malt" })).toBeChecked();
  await expect(page.getByRole("region", { name: "Preview", exact: true })).toHaveCount(0);

  await page.goto("/brew-insights");
  await expect(page.getByText("Test brew", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Export CSV" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Preview", exact: true })).toHaveCount(0);
});
