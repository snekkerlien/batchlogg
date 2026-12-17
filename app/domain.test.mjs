import assert from "node:assert/strict";
import test from "node:test";
import robots from "./robots.ts";
import sitemap from "./sitemap.ts";

test("search engine metadata points to the production domain", () => {
  const siteUrl = "https://batchlogg.com";
  const robotsMetadata = robots();

  assert.equal(robotsMetadata.host, siteUrl);
  assert.equal(robotsMetadata.sitemap, `${siteUrl}/sitemap.xml`);
  assert.ok(sitemap().length > 0);
  for (const entry of sitemap()) {
    assert.equal(new URL(entry.url).origin, siteUrl);
  }
  assert.ok(sitemap().some((entry) => new URL(entry.url).pathname === "/community/forum"));
  assert.ok(robotsMetadata.rules.allow.includes("/public-recipes/*"));
  assert.ok(robotsMetadata.rules.allow.includes("/members/*/recipes/*"));
});

test("the card installation guide is not listed in the sitemap", () => {
  assert.ok(!sitemap().some((entry) => new URL(entry.url).pathname === "/install"));
});
