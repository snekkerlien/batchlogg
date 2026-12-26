import assert from "node:assert/strict";
import { test } from "node:test";
import { BREWPILESS_FORMAT, controllerErrorKey, sensorLabel, suggestSensors } from "./controllers.js";
import { STRINGS } from "./strings.js";

test("Brewblox sensors get readable names and a sensible suggestion", () => {
  assert.equal(sensorLabel("spark-one/Beer Sensor/value[degC]"), "Beer Sensor · value · spark-one");
  const sensors = ["Fridge Sensor/value", "Beer Setpoint/setting", "Beer Sensor/value"]
    .map((name) => ({ key: `spark-one/${name}[degC]`, valueC: 18 }));
  assert.deepEqual(suggestSensors(sensors), {
    temperature: "spark-one/Beer Sensor/value[degC]",
    target: "spark-one/Beer Setpoint/setting[degC]",
  });
  assert.equal(suggestSensors(sensors.slice(0, 1)).target, "");
});

test("every problem has a text in both languages", () => {
  for (const code of ["inkbirdNoAnswer", "brewbloxNoSensors", "something else"]) {
    const key = controllerErrorKey(code);
    assert.ok(STRINGS.en[key] && STRINGS.nb[key], key);
  }
});

test("the BrewPiLess format is valid once BrewPiLess has filled it in", () => {
  const filled = JSON.parse(BREWPILESS_FORMAT.replace(/%[a-zA-Z]/g, "null"));
  assert.deepEqual(Object.keys(filled), ["name", "tempUnit", "beerTemp", "beerSet", "fridgeTemp", "fridgeSet", "gravity"]);
});
