import "../testing/alias.mjs";
import assert from "node:assert/strict";
import test from "node:test";

const { estimateFinalGravity, estimateGravity, maltExtract, measuredEfficiency, usualEfficiency } = await import("./gravityEstimate.ts");

const pale = (amount, extra = {}) => ({ name: "Pale ale malt", amount, unit: "kg", ebc: "5", ...extra });
const og = (options) => estimateGravity(options)?.og.toFixed(3);

test("the standard example gives 1.058", () => {
  assert.equal(og({ malts: [pale("5")], volume: "20", efficiency: "75" }), "1.058");
  assert.equal(og({ malts: [pale("5")], volume: 20 }), "1.058");
  assert.equal(og({ malts: [pale("5")], volume: 20, efficiency: 65 }), "1.050");
  assert.equal(og({ malts: [pale("5,0", { extract: "78,5" })], volume: "20,0", efficiency: 75 }), "1.057");
  assert.equal(og({ malts: [pale("5000", { unit: "g" })], volume: 20 }), "1.058");
});

test("sugar and malt extract skip the efficiency", () => {
  const sugar = { name: "Table sugar", amount: 1, unit: "kg", ebc: 0 };
  assert.equal(og({ malts: [sugar], volume: 20, efficiency: 50 }), "1.019");
  assert.equal(og({ malts: [{ name: "Light DME", amount: 2 }], volume: 20, efficiency: 50 }), "1.036");
});

test("nothing is estimated without malt, volume or believable amounts", () => {
  for (const options of [{ malts: [], volume: 20 }, { malts: null, volume: 20 }, { malts: [null], volume: 20 }, { malts: [pale("")], volume: 20 },
    { malts: [pale("5")], volume: "" }, { malts: [pale("5")], volume: 0 }, { malts: [pale("5000")], volume: 20 }]) {
    assert.equal(estimateGravity(options), null);
  }
});

test("the extract comes from the name, also in Norwegian", () => {
  for (const [name, percent] of [["Pilsner malt", 80], ["Maris Otter", 80], ["Hvetemalt", 80], ["Caramunich II", 75], ["Crystal 60", 75], ["Krystallmalt", 75],
    ["Pale chocolate", 70], ["Chocolate wheat", 70], ["Røstet bygg", 70], ["Carafa Special III", 70], ["Flaked oats", 72], ["Havregryn", 72], ["Flaked maize", 87],
    ["Honey malt", 75], ["Honning", 76], ["Dextrose", 100], ["Brown sugar", 100], ["Rice hulls", 0], ["Flytende maltekstrakt", 80], ["Tørr maltekstrakt", 95],
    ["Lys malt", 80], ["Byggmalt", 80], ["Basismalt", 80], ["Munkemalt", 80], ["Rugmalt", 80], ["Sort malt", 70], ["Brent bygg", 70], ["Ristet malt", 70], ["Fargemalt", 70],
    ["Røykmalt", 77], ["Røkt malt", 77], ["Brunmalt", 77], ["Aromamalt", 77], ["Syremalt", 60], ["Byggryn", 70], ["Tørket maltekstrakt", 95], ["Tørrmalt", 95]]) {
    assert.deepEqual([name, maltExtract({ name }).percent, maltExtract({ name }).known], [name, percent, true]);
  }
  assert.equal(maltExtract({ name: "Honey malt" }).mashed, true);
  assert.equal(maltExtract({ name: "Honning" }).mashed, false);
});

test("misspelled names are recognised", () => {
  for (const [name, percent] of [["Pislner malt", 80], ["Pilsnar", 80], ["Pael ale", 80], ["Marris oter", 80], ["Munnich", 80], ["Veinna", 80], ["Wheet malt", 80],
    ["Hvettemalt", 80], ["Hveitemallt", 80], ["Rugmallt", 80], ["Choclate wheat", 70], ["Chocalate malt", 70], ["Sjokoladmalt", 70], ["Sjokolate malt", 70], ["Rosted barley", 70], ["Rostet bygg", 70],
    ["Cristal 60", 75], ["Kristallmalt", 75], ["Krystalmalt", 75], ["Karamelmalt", 75], ["Carmel malt", 75], ["Melanodin", 75], ["Bisquit", 77], ["Roykmalt", 77], ["Aromtic", 77],
    ["Havregrynn", 72], ["Suger", 100], ["Suker", 100], ["Dextrosse", 100], ["Lactos", 76], ["Honing", 76], ["Maltextrakt", 80], ["Tormalt", 95]]) {
    assert.deepEqual([name, maltExtract({ name }).percent, maltExtract({ name }).known], [name, percent, true]);
  }
});

test("brands and other words are not taken for a malt type", () => {
  for (const name of ["Weyermann", "Viking", "Crisp", "Simpsons", "Castle", "BestMalz", "Muntons", "Briess", "Dingemans", "Swaen", "Gladfield", "Thomas Fawcett", "Warminster", "Patagonia",
    "Mystery", "Money", "Extra special", "Dark malt", "White malt", "Pearl", "Optic", "Halcyon", "Chit malt", "Drugstore", "Prune", "Malt", "Mal", "x", ""]) {
    assert.deepEqual([name, maltExtract({ name }).known], [name, false]);
  }
});

test("an unknown name uses a typical value and is mentioned", () => {
  assert.deepEqual([5, 120, 900].map((ebc) => maltExtract({ name: "Mystery", ebc }).percent), [80, 75, 70]);
  assert.deepEqual(estimateGravity({ malts: [pale("5"), { name: "Mystery", amount: "1", ebc: "5" }], volume: 20 }).guessed, ["Mystery"]);
  assert.deepEqual(estimateGravity({ malts: [{ name: "Mystery", amount: "1", extract: "79" }], volume: 20 }).guessed, []);
  assert.equal(maltExtract({ name: "Pilsner", extract: "140" }).percent, 80);
});

test("final gravity follows the attenuation, sugar ferments out and lactose stays", () => {
  const fg = (malts, attenuation) => {
    const estimate = estimateGravity({ malts, volume: 20, attenuation });
    return estimateFinalGravity(estimate.og, estimate.left).toFixed(3);
  };
  assert.equal(fg([pale("5")]), "1.014");
  assert.equal(fg([pale("5")], "81"), "1.011");
  assert.equal(fg([pale("5"), { name: "Dextrose", amount: 1 }]), "1.014");
  assert.equal(fg([pale("5"), { name: "Lactose", amount: 0.5 }]), "1.022");
});

const brew = (efficiency, extra = {}) => {
  const malts = [pale(5)];
  return { malts, volume_l: 20, og: estimateGravity({ malts, volume: 20, efficiency }).og, ...extra };
};

test("the efficiency is found from a measured OG", () => {
  assert.equal(Math.round(measuredEfficiency(brew(68))), 68);
  const malts = [pale(4), { name: "Dextrose", amount: 0.5 }];
  assert.equal(Math.round(measuredEfficiency({ malts, volume_l: 20, og: estimateGravity({ malts, volume: 20, efficiency: 70 }).og })), 70);
});

test("an OG that was never measured doesn't count", () => {
  assert.equal(measuredEfficiency(brew(75)), null);
  assert.equal(measuredEfficiency(brew(68, { brew_process: { efficiency: 68 } })), null);
  assert.equal(measuredEfficiency(brew(68, { recipe_og: brew(68).og })), null);
  assert.equal(measuredEfficiency(brew(20)), null);
  assert.equal(measuredEfficiency({ og: null, volume_l: 20, malts: [] }), null);
});

test("the usual efficiency needs three brews and uses the latest five", () => {
  assert.equal(usualEfficiency([brew(70), brew(72)]), null);
  assert.deepEqual(usualEfficiency([brew(70), brew(75), brew(71), brew(72)]), { percent: 71, batches: 3 });
  assert.deepEqual(usualEfficiency([60, 60, 60, 60, 60, 90].map((percent) => brew(percent))), { percent: 60, batches: 5 });
});
