import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

const ts = createRequire(import.meta.url)("typescript");
const root = new URL("../../", import.meta.url);
function load(path) {
  const exports = {};
  const code = ts.transpileModule(readFileSync(new URL(`${path}.ts`, root), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function("exports", "require", code)(exports, (name) => load(name.replace("@/", "")));
  return exports;
}
const { availableStock, dryHopReservations, updateDryHopStock } = load("lib/inventory/dryHopStock");
const { currentVolume, parseTransferredVolume, rackingLoss } = load("lib/brewing/batchVolume");
const { parseDryHops } = load("lib/brewing/dryHopSchedule");

const items = [
  { id: "citra", name: "Citra", unit: "g", category: "hops", amount: 100 },
  { id: "mosaic", name: "Mosaic", unit: "kg", category: "hops", amount: 0.5 },
];
const hop = (name, amount, contact) => ({ name, amount, contact });
const batch = (dry_hops, stock, added = {}, id = "b1") =>
  ({ id, name: `Batch ${id}`, type: "Beer", dry_hops, dry_hops_added: added, dry_hop_stock: stock });
const keys = (hops) => parseDryHops("Beer", hops).map(({ key }) => key);

test("only dry hops that are not added yet are reserved, in the unit of the item", () => {
  const hops = [hop("Citra", "50", "5"), hop("Citra", "10", "5"), hop("Mosaic", "100", "3"), hop("Other", "5", "3")];
  const [first, second, mosaic] = keys(hops);
  const stock = { [first]: { itemId: "citra" }, [second]: { itemId: "citra" }, [mosaic]: { itemId: "mosaic" } };
  const reservations = dryHopReservations(
    [
      batch(hops, stock),
      batch(hops, { ...stock, [first]: { itemId: "citra", used: 50 } }, { [first]: "2026-12-25T00:00:00Z" }, "b2"),
      batch(hops, null, {}, "b3"),
    ],
    items
  );
  assert.equal(reservations.get("citra").amount, 70);
  assert.deepEqual(reservations.get("citra").batches.map(({ id, amount }) => [id, amount]), [["b1", 60], ["b2", 10]]);
  assert.equal(availableStock({ amount: "100", reserved: reservations.get("citra") }), 30);
  assert.equal(availableStock({ amount: 0.5, reserved: reservations.get("mosaic") }), 0.3);
  assert.equal(availableStock({ amount: 20, reserved: { amount: 50, batches: [] } }), 0);
});

test("editing keeps what is reserved, taken and added when the contact time changes", () => {
  const hops = [hop("Citra", "50", "5"), hop("Mosaic", "30", "3")];
  const [citra, mosaic] = keys(hops);
  const time = "2026-12-25T00:00:00Z";
  const before = batch(
    hops,
    { [citra]: { itemId: "citra", used: 50, unit: "g" }, [mosaic]: { itemId: "mosaic" } },
    { [citra]: time }
  );
  const edited = [hop("Citra", "50", "7"), hop("Mosaic", "40", "3")];
  assert.deepEqual(updateDryHopStock(before, edited, items), {
    dry_hops_added: { [keys(edited)[0]]: time },
    dry_hop_stock: { [keys(edited)[0]]: { itemId: "citra", used: 50, unit: "g" }, [mosaic]: { itemId: "mosaic" } },
  });
});

test("new dry hops are reserved only for batches that use inventory", () => {
  const added = [hop("citra ", "20", "2"), hop("Unknown", "20", "2")];
  const [citra] = keys(added);
  assert.deepEqual(updateDryHopStock(batch([], {}), added, items).dry_hop_stock, { [citra]: { itemId: "citra" } });
  assert.deepEqual(updateDryHopStock(batch([], null), added, items), { dry_hops_added: {} });
  const twoOfTheSame = [...items, { ...items[0], id: "citra-2" }];
  assert.deepEqual(updateDryHopStock(batch([], {}), added, twoOfTheSame).dry_hop_stock, {});
});

test("transferred volumes are optional and never more than there was", () => {
  assert.equal(parseTransferredVolume("", 20), null);
  assert.equal(parseTransferredVolume(null, 20), null);
  assert.equal(parseTransferredVolume("18.5", 20), 18.5);
  assert.equal(parseTransferredVolume("20.003", 20), 20);
  for (const wrong of ["21", "0", "-1", "x"]) assert.equal(parseTransferredVolume(wrong, 20), undefined);
  assert.equal(rackingLoss({ volume_l: 20 }), 0);
  assert.equal(currentVolume({ volume_l: 20, secondary_volume_l: 19, conditioning_volume_l: null }), 19);
  assert.equal(rackingLoss({ volume_l: 20, secondary_volume_l: 19, conditioning_volume_l: 18.3 }), 1.7);
});
