import assert from "node:assert/strict";
import test from "node:test";
import robots from "./robots.ts";
import {
  buildPublicRecipeSitemapEntries,
  getPublicRecipeSitemapEntries,
  PUBLIC_SITE_URL,
  staticSitemapEntries,
} from "../lib/seo/publicRecipeSitemap.ts";

test("search engine metadata points to the production domain", () => {
  const siteUrl = PUBLIC_SITE_URL;
  const robotsMetadata = robots();

  assert.equal(robotsMetadata.host, siteUrl);
  assert.equal(robotsMetadata.sitemap, `${siteUrl}/sitemap.xml`);
  const sitemap = staticSitemapEntries();
  assert.ok(sitemap.length > 0);
  for (const entry of sitemap) {
    assert.equal(new URL(entry.url).origin, siteUrl);
  }
  assert.ok(sitemap.some((entry) => new URL(entry.url).pathname === "/community/forum"));
  assert.ok(robotsMetadata.rules.allow.includes("/public-recipes/*"));
  assert.ok(robotsMetadata.rules.allow.includes("/members/*/recipes/*"));
});

test("the card installation guide is not listed in the sitemap", () => {
  assert.ok(!staticSitemapEntries().some((entry) => new URL(entry.url).pathname === "/install"));
});

test("the sitemap contains canonical URLs for public recipes only", () => {
  const entries = buildPublicRecipeSitemapEntries(
    [{ id: "author-1", username: "A Brewer" }],
    [
      { id: "recipe-1", user_id: "author-1", created_at: "2026-12-17T12:00:00Z" },
      { id: "private-author-recipe", user_id: "author-2", created_at: "2026-12-17T12:00:00Z" },
    ],
    "https://batchlogg.com",
  );
  assert.deepEqual(entries.map((entry) => entry.url), [
    "https://batchlogg.com/members/A%20Brewer/recipes/recipe-1",
  ]);
});

test("the sitemap query includes only recipes with public authors", async () => {
  const rows = {
    profiles: [
      { id: "author-1", username: "A Brewer", is_public: true },
      { id: "author-2", username: "Private Brewer", is_public: false },
    ],
    recipes: [
      { id: "recipe-1", user_id: "author-1", created_at: "2026-12-17T12:00:00Z", is_public: true },
      { id: "private-recipe", user_id: "author-1", created_at: "2026-12-17T12:00:00Z", is_public: false },
      { id: "private-author-recipe", user_id: "author-2", created_at: "2026-12-17T12:00:00Z", is_public: true },
    ],
  };
  const serviceRole = {
    from(table) {
      const filters = [];
      const query = {
        select() { return query; },
        eq(field, value) { filters.push((row) => row[field] === value); return query; },
        in(field, values) { filters.push((row) => values.includes(row[field])); return query; },
        order() { return query; },
        range() { return query; },
        then(resolve, reject) {
          const data = (rows[table] ?? []).filter((row) => filters.every((filter) => filter(row)));
          return Promise.resolve({ data, error: null }).then(resolve, reject);
        },
      };
      return query;
    },
  };
  const entries = await getPublicRecipeSitemapEntries(serviceRole, PUBLIC_SITE_URL);
  assert.deepEqual(entries.map((entry) => entry.url), [
    `${PUBLIC_SITE_URL}/members/A%20Brewer/recipes/recipe-1`,
  ]);
});
