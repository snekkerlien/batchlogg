import assert from "node:assert/strict";
import test from "node:test";
import { cartUrl, checkStock, productName, readCatalogue } from "./catalogue.ts";
import { isPastBestBefore, matchProducts, searchProducts } from "./matchProducts.ts";

let next = 1;
const product = (type, title, price = 10, variants = [["Default Title", true]]) => ({
  title, type, url: `https://shop.example/${next}`,
  variants: variants.map(([name, available, cost = price]) => ({ id: String(next++), title: name, price: cost, available })),
});
const MALT = [
  ["Hel - Alle sorter blandet i en pose", true], ["Hel - Pakket separat per maltsort", true],
  ["Knust - Alle sorter blandet i en pose (+0.50 kr)", true, 11],
];
const PRODUCTS = [
  product("Basemalt", "Maris Otter Pale Ale Malt 5 EBC 100 g - Muntons", 3, MALT),
  product("Basemalt", "25 kg Maris Otter Pale Ale Malt 5 EBC - Muntons", 600, [["Hel", true], ["Knust (+100 kr)", true, 700]]),
  product("Basemalt", "Hvetemalt 3 EBC 100 g - Muntons", 3, MALT),
  product("Spesialmalt", "CARAFA Special Type 2 1050-1250 EBC 100 g - Weyermann", 4, MALT),
  product("Spesialmalt", "CARAFA Special Type 3 1300-1500 EBC 100 g - Weyermann", 4, MALT),
  product("Humle", "Citra (US) 14% - 2025 - 100 g humlepellets", 99),
  product("Humle", "Citra (US) 13% - 2022 - 100 g humlepellets", 39),
  product("Allgrain", "Citra & Sauvin allgrain bryggesett / ølsett 23 liter"),
  product("Ølgjær", "SafAle US-05 tørrgjær 11,5 g - Fermentis", 55),
  product("Ølgjær", "SafAle S-04 tørrgjær 11,5 g - Fermentis", 55),
  product("Fersk gjær", "WLP001 California Ale – White Labs", 198, [["Best før: 22 Mai 2020", true, 98], ["Best før: 30 November 2090", true]]),
  product("Vannjustering", "Kalsiumsulfat CaSO4 100g Gips / Gypsum / CaSO4", 40, [["Default Title", false]]),
  product("Krydder", "Korianderfrø, hele 25 g", 29),
  product("Spraymalt", "Lys spraymalt 1 kg", 159),
  product("Spraymalt", "Mørk spraymalt 1 kg", 159),
];
const find = (name, values = {}) =>
  matchProducts([{ id: "a", name, amount: 0, unit: "", category: null, ebc: null, ...values }], PRODUCTS)[0];
const best = (match) => match.options[0] && `${match.options[0].quantity} x ${match.options[0].title}`;

test("malt is counted in the shop's packs, with each way of packing", () => {
  const match = find("Maris Otter", { amount: 4.55, unit: "kg", category: "malts" });
  assert.equal(best(match), "46 x Maris Otter Pale Ale Malt 5 EBC 100 g - Muntons");
  assert.equal(match.sure, true);
  assert.deepEqual(Object.keys(match.options[0].variants).sort(), ["crushed", "whole", "wholeSeparate"]);
  assert.equal(match.options[0].variants.crushed.price, 11);
  // A sack is one kind of malt, so it can be chosen however the rest is packed.
  assert.deepEqual(match.options[1].variants.crushedSeparate, match.options[1].variants.crushed);
  assert.equal(match.options[1].quantity, 1);
});

test("English and Norwegian names are the same product", () => {
  assert.match(best(find("Wheat malt", { category: "malts" })), /Hvetemalt/);
  assert.match(best(find("Light Dry Malt Extract", { category: "fermentables" })), /Lys spraymalt/);
  assert.match(best(find("Coriander Seeds", { amount: 20, unit: "g" })), /^1 x Korianderfrø/);
});

test("when something is added is not part of its name", () => {
  for (const [name, expected] of [
    ["Tørket søtt appelsinskall @ 5 min", "Tørket søtt appelsinskall"],
    ["Knuste korianderfrø @ 5min", "Knuste korianderfrø"],
    ["Citra (60 min)", "Citra"],
    ["Citra - 10 minutter", "Citra"],
    ["Mosaic dry hop 3 days", "Mosaic"],
    ["Saaz ved 15 min", "Saaz"],
    ["Mosaic (tørrhumling 4 dager)", "Mosaic"],
    ["WLP001", "WLP001"],
    ["Carafa Special II", "Carafa Special II"],
    ["Crystal 150", "Crystal 150"],
    ["5 min", "5 min"],
  ]) assert.equal(productName(name), expected);
  assert.match(best(find(productName("Knuste korianderfrø @ 5min"), { category: "flavorings" })), /Korianderfrø/);
});

test("numbers and codes have to be the same", () => {
  assert.match(best(find("Carafa Special III", { category: "malts" })), /Type 3/);
  assert.match(best(find("us 05", { amount: 1 })), /US-05/);
  assert.equal(best(find("WLP002")), undefined);
  assert.equal(best(find("11.5 g of nothing we know")), undefined);
});

test("a pack of yeast is enough when it is slightly smaller, and a number means packs", () => {
  assert.equal(find("US-05", { amount: 12, unit: "g", category: "yeast" }).options[0].quantity, 1);
  assert.equal(find("US-05", { amount: 2, category: "yeast" }).options[0].quantity, 2);
});

test("fresh hops and yeast come first, and kits are never offered for an ingredient", () => {
  const citra = find("Citra", { amount: 120, unit: "g", category: "hops" });
  assert.equal(best(citra), "2 x Citra (US) 14% - 2025 - 100 g humlepellets");
  assert.equal(citra.options.length, 2);
  assert.match(best(find("WLP001", { category: "yeast" })), /2090/);
  assert.equal(isPastBestBefore("Best før: 16 Mars 2026", new Date("2026-03-16T12:00:00Z")), false);
  assert.equal(isPastBestBefore("Best før: 16 Mars 2026", new Date("2026-03-17T12:00:00Z")), true);
  assert.equal(isPastBestBefore("BEST FØR: 29.04.26", new Date("2026-05-01")), true);
  assert.equal(isPastBestBefore("SafAle US-05"), false);
});

test("what is sold out is said, and an amount that can't be compared is not trusted", () => {
  const gypsum = find("Gypsum", { amount: 10, unit: "g", category: "water" });
  assert.equal(gypsum.options.length, 0);
  assert.match(gypsum.soldOut.title, /Gypsum/);
  const litres = find("Citra", { amount: 1, unit: "l", category: "hops" });
  assert.equal(litres.options[0].checkAmount, true);
  assert.equal(litres.sure, false);
});

test("a sold out first choice is always mentioned, and what replaces it is not chosen for you", () => {
  const swap = (products, values) => matchProducts([{ id: "a", amount: 200, unit: "g", ebc: null, ...values }], products)[0];
  const soldOut = [["Default Title", false]];
  // Only a sack is left of the same malt.
  const malt = swap([
    product("Basemalt", "Vienna Malt 10 EBC 100 g - Muntons", 3, [["Hel", false]]),
    product("Basemalt", "25 kg Vienna Malt 10 EBC - Muntons", 600, [["Hel", true]]),
  ], { name: "Vienna", category: "malts" });
  assert.match(malt.soldOut.title, /100 g/);
  assert.equal(malt.sure, false);
  // Another maker is closer by name.
  const other = swap([
    product("Basemalt", "Pilsnermalt 3 EBC 100 g - Weyermann", 3, soldOut),
    product("Basemalt", "Pilsnermalt 3 EBC 100 g - Muntons", 3),
  ], { name: "Weyermann Pilsner", category: "malts" });
  assert.match(other.soldOut.title, /Weyermann/);
  assert.equal(other.sure, false);
  // Caps in another color are as good.
  const caps = swap([
    product("Kapsler", "Blå flaskekapsler 26 mm – 100 stk", 30, soldOut), product("Kapsler", "Gull flaskekapsler 26 mm – 100 stk", 35),
  ], { name: "Crown caps", amount: 100, unit: "pcs", category: "packaging" });
  assert.equal(caps.soldOut, null);
  assert.equal(caps.sure, true);
});

test("the shop is asked once for each product how many it can deliver", async () => {
  let asked;
  const answer = (cart, userErrors = []) => async (_url, init) => {
    asked = JSON.parse(init.body).variables.lines;
    return Response.json({ data: { cartCreate: { cart, userErrors } } });
  };
  const line = (id, quantity) => ({ quantity, merchandise: { id: `gid://shopify/ProductVariant/${id}`, price: { amount: "3.8" } } });
  const wanted = [{ id: "1", quantity: 20 }, { id: "2", quantity: 1 }, { id: "1", quantity: 25 }];
  assert.deepEqual(await checkStock(wanted, answer({ lines: { nodes: [line(2, 0), line(1, 11)] } })), [
    { id: "2", quantity: 0, price: 3.8 }, { id: "1", quantity: 11, price: 3.8 },
  ]);
  assert.deepEqual(asked, [
    { merchandiseId: "gid://shopify/ProductVariant/1", quantity: 45 }, { merchandiseId: "gid://shopify/ProductVariant/2", quantity: 1 },
  ]);
  await assert.rejects(checkStock(wanted, answer(null, [{ message: "Not a product" }])), /Not a product/);
});

test("the cart combines the same product", () => {
  const url = new URL(cartUrl([{ id: "1", quantity: 2 }, { id: "2", quantity: 1 }, { id: "1", quantity: 3 }]));
  assert.equal(url.pathname, "/cart/add");
  assert.deepEqual([...url.searchParams], [
    ["items[0][id]", "1"], ["items[0][quantity]", "5"], ["items[1][id]", "2"], ["items[1][quantity]", "1"], ["return_to", "/cart"],
  ]);
});

test("all pages of the shop are read, or none", async () => {
  const page = (hasNextPage) => Response.json({ data: { products: {
    pageInfo: { hasNextPage, endCursor: "next" },
    nodes: [{ title: "Citra  100 g", handle: "citra", productType: "Humle", variants: { nodes: [
      { id: "gid://shopify/ProductVariant/42", title: "Default Title", availableForSale: true, price: { amount: "99.0" } },
    ] } }],
  } } });
  let calls = 0;
  const products = await readCatalogue(async () => page(++calls === 1));
  assert.equal(products.length, 2);
  assert.deepEqual(products[0], {
    title: "Citra 100 g", type: "Humle", url: "https://www.homebrew.no/products/citra",
    variants: [{ id: "42", title: "Default Title", price: 99, available: true }],
  });
  calls = 0;
  await assert.rejects(readCatalogue(async () => (++calls === 1 ? page(true) : new Response("", { status: 429 }))));
});

test("a search finds half-written words, other names and sold-out products", () => {
  const item = { id: "a", name: "Hop", amount: 250, unit: "g", category: "hops", ebc: null };
  const search = (query) => searchProducts(item, query, PRODUCTS).results;
  assert.match(search("citr")[0].option.title, /Citra/);
  assert.equal(search("citra 2025")[0].option.quantity, 3);
  // Kits are left out of the suggestions, but can be searched for.
  assert.ok(search("citra").some(({ option }) => /bryggesett/.test(option.title)));
  assert.match(search("wheat malt")[0].option.title, /Hvetemalt/);
  assert.match(search("s04")[0].option.title, /S-04/);
  assert.deepEqual(search("gypsum").map(({ available }) => available), [false]);
  assert.equal(search("maris otter").length, 2);
  // What fits the amount comes before a sack.
  const malt = { ...item, amount: 1, unit: "kg", category: "malts" };
  assert.match(searchProducts(malt, "maris", PRODUCTS).results[0].option.title, /100 g/);
  assert.deepEqual(search("zzz"), []);
  assert.deepEqual(search(" - "), []);
});
