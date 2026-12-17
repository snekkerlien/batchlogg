import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getPremiumAccessSources,
  hasPremiumEntitlement,
  hasProEntitlement,
} from "./permissions.ts";

test("Pro includes Premium, but Premium does not include Pro", () => {
  assert.equal(hasPremiumEntitlement("pro", "member"), true);
  assert.equal(hasProEntitlement("pro", "member"), true);
  assert.equal(hasProEntitlement("premium", "member"), false);
  assert.deepEqual(
    getPremiumAccessSources({
      account_tier: "pro",
      premium_grant_source: "manual",
      membership_status: "member",
    }),
    ["manual"]
  );
});

test("eligible membership roles grant Pro even on the Free tier", () => {
  for (const role of ["admin", "developer", "owner", "moderator", "partner", "sponsor", "founder"]) {
    assert.equal(hasProEntitlement("free", role), true, role);
  }
  assert.equal(hasProEntitlement("free", "member"), false);
  assert.equal(hasProEntitlement("free", "pro-brewer"), false);
});

test("classifies a manual Premium grant", () => {
  assert.deepEqual(
    getPremiumAccessSources({
      account_tier: "premium",
      premium_grant_source: "manual",
      membership_status: "member",
    }),
    ["manual"]
  );
});

test("classifies subscription-based Premium access", () => {
  assert.deepEqual(
    getPremiumAccessSources({
      account_tier: "premium",
      premium_grant_source: "stripe",
      membership_status: "member",
    }),
    ["subscription"]
  );
});

test("includes role-based access alongside other grant sources", () => {
  assert.deepEqual(
    getPremiumAccessSources({
      account_tier: "premium",
      premium_grant_source: "manual",
      membership_status: "moderator",
    }),
    ["manual", "role"]
  );
  assert.deepEqual(
    getPremiumAccessSources({
      account_tier: "free",
      premium_grant_source: null,
      membership_status: "founder",
    }),
    ["role"]
  );
  assert.deepEqual(
    getPremiumAccessSources({
      account_tier: "free",
      premium_grant_source: null,
      membership_status: "developer",
    }),
    ["role"]
  );
  assert.equal(hasPremiumEntitlement("free", "developer"), true);
});
