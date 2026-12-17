import assert from "node:assert/strict";
import { test } from "node:test";
import { planForPriceIds } from "./plans.ts";

test("subscriptions on the Pro price grant Pro and other prices grant Premium", () => {
  assert.equal(planForPriceIds(["price_pro"], "price_pro"), "pro");
  assert.equal(planForPriceIds(["price_premium"], "price_pro"), "premium");
  assert.equal(planForPriceIds(["price_pro"], undefined), "premium");
  assert.equal(planForPriceIds(["price_pro"], ""), "premium");
});
