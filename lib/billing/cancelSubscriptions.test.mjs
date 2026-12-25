import assert from "node:assert/strict";
import { test } from "node:test";
import { cancelUserSubscriptions } from "./cancelSubscriptions.ts";

function database(own, businesses, error = null) {
  return {
    from: (table) => ({
      select: () => ({
        eq: () => table === "profiles"
          ? { maybeSingle: async () => ({ data: own && { stripe_subscription_id: own }, error }) }
          : Promise.resolve({ data: businesses.map((id) => ({ stripe_subscription_id: id })), error: null }),
      }),
    }),
  };
}

function stripe(statuses, cancelError) {
  const cancelled = [];
  return {
    cancelled,
    subscriptions: {
      retrieve: async (id) => {
        if (!statuses[id]) throw Object.assign(new Error("No such subscription"), { code: "resource_missing" });
        return { status: statuses[id] };
      },
      cancel: async (id) => {
        if (cancelError) throw cancelError;
        cancelled.push(id);
      },
    },
  };
}

test("cancels the user's own and business subscriptions, but not ended or unknown ones", async () => {
  const client = stripe({ sub_own: "active", sub_late: "past_due", sub_old: "canceled" });
  await cancelUserSubscriptions(database("sub_own", ["sub_late", "sub_old", "sub_gone", null]), "user", () => client);
  assert.deepEqual(client.cancelled, ["sub_own", "sub_late"]);
});

test("does not need Stripe when there is no subscription", async () => {
  await cancelUserSubscriptions(database(null, []), "user", () => { throw new Error("not configured"); });
});

test("stops when the subscription can't be read or cancelled", async () => {
  await assert.rejects(cancelUserSubscriptions(database(null, [], { message: "down" }), "user", () => stripe({})), /down/);
  const failing = stripe({ sub_own: "active" }, new Error("Stripe is down"));
  await assert.rejects(cancelUserSubscriptions(database("sub_own", []), "user", () => failing), /Stripe is down/);
});
