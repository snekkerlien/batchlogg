import assert from "node:assert/strict";
import { test } from "node:test";
import "../testing/alias.mjs";

const { parseBeerJson, parseBeerXml, recipeToBeerXml } = await import("./beerFileFormats.ts");

test("Batchlogg JSON imports preserve yeast package counts", () => {
  const [recipe] = parseBeerJson(
    JSON.stringify({
      name: "Imported recipe",
      type: "Beer",
      batch_size: { value: 20, unit: "L" },
      yeast_package_count: 2,
    })
  );
  assert.equal(recipe.yeast_package_count, 2);
});

test("BeerJSON imports reject invalid yeast package counts", () => {
  assert.throws(
    () =>
      parseBeerJson(
        JSON.stringify({
          name: "Imported recipe",
          yeast_package_count: 1.5,
        })
      ),
    /whole number of yeast packages/
  );
});

function hopFile(time, use = "Dry Hop") {
  return `<?xml version="1.0"?><RECIPES><RECIPE><NAME>IPA</NAME><HOPS><HOP><NAME>Citra</NAME><AMOUNT>0.05</AMOUNT><USE>${use}</USE><TIME>${time}</TIME></HOP></HOPS></RECIPE></RECIPES>`;
}

test("BeerXML dry hop times are minutes and become days", () => {
  for (const [time, days] of [["7200", 5], ["7200.0000000", 5], ["10080", 7], ["2160", 1.5]]) {
    const [recipe] = parseBeerXml(hopFile(time));
    assert.equal(recipe.dry_hops[0].contact, days, time);
  }
});

test("older BeerXML files from Batchlogg, with dry hop times in days, still work", () => {
  assert.equal(parseBeerXml(hopFile("5"))[0].dry_hops[0].contact, 5);
});

test("BeerXML boil times stay in minutes", () => {
  assert.equal(parseBeerXml(hopFile("60", "Boil"))[0].hops[0].time, 60);
});

test("dry hop days survive a BeerXML export and import", () => {
  for (const contact of ["3", "14"]) {
    const xml = recipeToBeerXml({ name: "IPA", type: "Beer", hops: [], dry_hops: [{ name: "Citra", amount: "50", contact }] });
    assert.match(xml, new RegExp(`<TIME>${contact * 1440}</TIME>`));
    assert.equal(parseBeerXml(xml)[0].dry_hops[0].contact, Number(contact));
  }
});
