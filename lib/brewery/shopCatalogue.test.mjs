import assert from "node:assert/strict";
import { test } from "node:test";
import "../testing/alias.mjs";

const { readProductValues } = await import("./productValues.ts");
const { fitAnswer, guessCategory, plainText, priceText, readCatalogueFile, readShopifyPage, readWooCommercePage } = await import("./shopCatalogue.ts");
const { validateBreweryProduct } = await import("./products.ts");
const { fetchPublicFile, isPublicAddress } = await import("./public-fetch.ts");

test("prices are read whichever way they are written", () => {
  const cases = { "1 299,50 kr": "1299.50", "1,299.50": "1299.50", "129": "129", "129.0": "129.0", "1.299": "1299", "kr 49,-": "49", "0": "", "": "", free: "" };
  for (const [written, price] of Object.entries(cases)) assert.equal(priceText(written), price, written);
});

test("descriptions become plain text", () => {
  assert.equal(plainText("<p>Pale &amp; dry</p><ul><li>5&#160;kg</li><li>&oslash;l</li></ul><script>alert(1)</script>"), "Pale & dry\n\n- 5 kg\n- øl");
  assert.equal(plainText("&#99999999; &unknown;"), "&#99999999; &unknown;");
});

test("categories are guessed from the name first", () => {
  assert.equal(guessCategory("Hazy IPA all-grain recipe kit"), "all-grain-kit");
  assert.equal(guessCategory("Ink IPA Allgrain bryggesett / ølsett 25 liter", "Allgrain"), "all-grain-kit");
  assert.equal(guessCategory("Pale Ale bryggesett 2,5 kg", "Ekstrakt"), "malt-extract-kit");
  assert.equal(guessCategory("Pear Cider bryggesett", "Cidersett"), "");
  assert.equal(guessCategory("Bryggemaskin 40 l", "Allgrain"), "brewing-equipment");
  assert.equal(guessCategory("Citra hops 100 g", "Beer"), "brewing-ingredients");
  assert.equal(guessCategory("Ringnes Pils", ""), "beer");
  assert.equal(guessCategory("Shoes"), "");
});

test("Shopify and WooCommerce pages are read, and other answers are not", () => {
  const page = readShopifyPage({ data: { products: { pageInfo: { hasNextPage: true, endCursor: "x" }, nodes: [{
    title: "Pilsner malt", handle: "pils", productType: "Malt", tags: ["grain"], description: "Pale", onlineStoreUrl: null,
    featuredImage: { url: "https://cdn.shopify.com/a.jpg" }, priceRange: { minVariantPrice: { amount: "69.0", currencyCode: "NOK" } },
  }, { title: "" }] } } }, "https://shop.example.com");
  assert.deepEqual(page, { next: "x", items: [{
    name: "Pilsner malt", type: "Malt", category: "brewing-ingredients", description: "Pale", price: "69", currency: "NOK",
    url: "https://shop.example.com/products/pils", imageUrl: "https://cdn.shopify.com/a.jpg", batchSizeLiters: "", abv: "", ebc: "", ibu: "",
  }] });
  assert.equal(readShopifyPage({ errors: [] }, "https://a.no"), null);
  const [woo] = readWooCommercePage([{ name: "Stout &#8211; 0,33", permalink: "http://a.no/p", categories: [{ name: "Øl" }], prices: { price: "4990", currency_code: "NOK", currency_minor_unit: 2 }, images: [] }]);
  assert.deepEqual([woo.name, woo.price, woo.currency, woo.url, woo.category], ["Stout – 0,33", "49.9", "NOK", "https://a.no/p", "beer"]);
  assert.equal(readWooCommercePage({ code: "rest_no_route" }), null);
});

const values = (name, html) => {
  const { batchSizeLiters, abv, ebc, ibu } = readProductValues(name, plainText(html));
  return [batchSizeLiters, abv, ibu, ebc].join(" ");
};

test("batch size, strength, bitterness and color are found in the description", () => {
  assert.equal(values("Ink IPA ølsett 25 liter", "<ul><li><b>Alkoholinnhold:</b> ca. 6,3%</li><li>IBU: ca. 64 (bitter)</li><li>Farge: 8 EBC (halmgul)</li><li>Volum: 23-25 liter</li></ul>"), "25 6.3 64 8");
  assert.equal(values("Emperor", "<table><tr><td>EBC</td><td>116</td></tr><tr><td>IBU</td><td>24</td></tr><tr><td>ABV</td><td>12 %</td></tr><tr><td>Volum</td><td>20 L</td></tr></table>"), "20 12 24 116");
  assert.equal(values("Barth", "<p>Ferdig vørter til 20 liter New England IPA på ca. 6 %, 50 IBU og 9 EBC.</p>"), "20 6 50 9");
  assert.equal(values("Fredagspils", "<p>Alkohol: ca. 4,7 %, bitterhet ca. 20 IBU, farge 6 EBC</p><p>Volum: 15 liter - fyll opp til 20 liter</p>"), "20 4.7 20 6");
  assert.equal(values("Irish stout kit", "<p>ABV 4.2% | IBU 37-51 | SRM 40<br>Batch size: 5 gallons</p>"), "18.9 4.2 44 79");
  assert.equal(values("Pale ale 23 L", "7 EBC 31 IBU, alcohol by volume: 5.5 %"), "23 5.5 31 7");
});

test("a kit for several sizes uses the values of the standard size", () => {
  const sizes = "<p>15 liter (uten vann): ABV 6,8 %, OG 1.062, IBU 32, EBC 10<br>20 liter (tilsett 5 liter vann): ABV 5,3 %, OG 1.047, IBU 28, EBC 9<br>25 liter: ABV 4,7 %, IBU 23, EBC 7</p>";
  assert.equal(values("FWK", sizes), "20 5.3 28 9");
  assert.equal(values("FWK", `<p>(15 liter er standard)</p>${sizes}`), "15 6.8 32 10");
});

test("other numbers are not mistaken for the values of the product", () => {
  assert.equal(values("Kit", "<p>95 % eplejuice, 72 % hvetemalt. OG 1.060. 6 g sukker per liter. Et gjæringskar på 30 liter. Fat: 2,2 volum CO2. Alkoholtoleranse 9 %. +1,6 % alkohol. Bitterhet: 1/5</p>"), "   ");
  assert.equal(values("", ""), "   ");
});

test("a value at the end of a long description is still found", () => {
  const [item] = readShopifyPage({ data: { products: { nodes: [{ title: "Kit", handle: "k", descriptionHtml: `<p>${"Godt øl. ".repeat(400)}</p><p>IBU: 30</p>` }] } } }, "https://a.no").items;
  assert.deepEqual([item.ibu, item.description.length], ["30", 1500]);
});

test("a big shop gets shorter descriptions, not fewer products", () => {
  const items = Array.from({ length: 50 }, () => ({ name: "Kit", description: "ø".repeat(1500) }));
  const fitted = fitAnswer(items, 60_000);
  assert.equal(fitted.length, 50);
  assert.ok(new TextEncoder().encode(JSON.stringify(fitted)).length <= 60_000);
  assert.equal(fitAnswer(items), items);
});

test("files from Shopify, WooCommerce and Excel are read", () => {
  const shopify = readCatalogueFile('Handle,Title,Body (HTML),Type,Variant Price,Image Src\nipa,IPA kit,"<p>Good, dry</p>",All-grain kit,399.00,https://a.no/1.jpg\nipa,,,,,https://a.no/2.jpg');
  assert.deepEqual(shopify.map((item) => [item.name, item.price, item.category, item.description, item.imageUrl]), [["IPA kit", "399.00", "all-grain-kit", "Good, dry", "https://a.no/1.jpg"]]);
  const woo = readCatalogueFile('ID,Type,Name,Regular price,Categories,Images\n1,simple,Humle,49,Råvarer,"https://a.no/1.jpg, https://a.no/2.jpg"');
  assert.deepEqual([woo[0].type, woo[0].imageUrl], ["Råvarer", "https://a.no/1.jpg"]);
  assert.equal(readCatalogueFile("\uFEFFNavn;Pris;Valuta\r\nMjød;199,90;nok\r\n")[0].price, "199.90");
  assert.throws(() => readCatalogueFile("a,b\n1,2"), /no column with product names/);
});

test("an imported product passes the same check as one that is written by hand", () => {
  const [item] = readCatalogueFile("name,price,currency,url,description\nStout,49.9,NOK,https://a.no/p,Dark");
  const product = validateBreweryProduct({ ...item, priceCurrency: item.currency, productUrl: item.url, style: item.type, category: "non-alcoholic", packageSize: "", abv: "" });
  assert.deepEqual([product.name, product.price, product.price_currency, product.product_url], ["Stout", 49.9, "NOK", "https://a.no/p"]);
});

test("alcoholic drinks can't be listed", () => {
  const drink = { name: "Stout", description: "", priceCurrency: "NOK", price: "49.9", productUrl: "https://a.no/p", style: "", packageSize: "", batchSizeLiters: "", ebc: "", ibu: "" };
  assert.ok(validateBreweryProduct({ ...drink, category: "non-alcoholic", abv: "2.5" }));
  assert.ok(!validateBreweryProduct({ ...drink, category: "non-alcoholic", abv: "4.7" }));
  assert.ok(!validateBreweryProduct({ ...drink, category: "beer", abv: "4.7" }));
  assert.ok(validateBreweryProduct({ ...drink, category: "all-grain-kit", abv: "4.7" }));
});

test("an endless description is cut before it is read", () => {
  const start = performance.now();
  const [item] = readCatalogueFile(`name,description\nIPA kit,${"abv 5 l ".repeat(100_000)}`);
  assert.equal(item.description.length <= 1500, true);
  assert.equal(performance.now() - start < 5_000, true);
});

test("addresses inside a network are never opened", async () => {
  for (const address of ["23.227.38.65", "8.8.8.8"]) assert.equal(isPublicAddress(address, 4), true, address);
  assert.equal(isPublicAddress("2606:4700::1111", 6), true);
  for (const address of ["10.0.0.1", "127.0.0.1", "169.254.169.254", "192.168.1.20", "172.20.0.1", "0.0.0.0", "100.64.0.1"]) assert.equal(isPublicAddress(address, 4), false, address);
  for (const address of ["::1", "::ffff:10.0.0.1", "::ffff:8.8.8.8", "fd00::1", "fe80::1", "64:ff9b::a00:1", "2002:a00:1::"]) assert.equal(isPublicAddress(address, 6), false, address);
  assert.equal(isPublicAddress("8.8.8.8", 6), false);
  const options = { accept: "*/*", contentTypes: ["text"], maxBytes: 10 };
  for (const url of ["http://example.com", "https://127.0.0.1/", "https://[::1]/", "https://localhost/", "https://a.internal/", "https://user:x@example.com/", "https://example.com:8443/"]) {
    await assert.rejects(fetchPublicFile(url, options), /Only public HTTPS/, url);
  }
});
