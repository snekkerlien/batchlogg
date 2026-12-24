import assert from "node:assert/strict";
import test from "node:test";
import {
  decodePicture,
  fermentationDay,
  MAX_PICTURE_BYTES,
  secondsUntilNextPicture,
} from "./pictures.ts";

const jpeg = (size) => {
  const bytes = Buffer.alloc(size, 1);
  bytes.set([0xff, 0xd8, 0xff]);
  bytes.set([0xff, 0xd9], size - 2);
  return bytes;
};

test("only complete JPEG pictures within the size limit are accepted", () => {
  assert.deepEqual(decodePicture(jpeg(100).toString("base64")), jpeg(100));
  assert.equal(decodePicture(jpeg(MAX_PICTURE_BYTES).toString("base64"))?.length, MAX_PICTURE_BYTES);
  assert.equal(decodePicture(jpeg(MAX_PICTURE_BYTES + 1).toString("base64")), null);
  assert.equal(decodePicture(jpeg(100).subarray(0, 90).toString("base64")), null);
  assert.equal(decodePicture(Buffer.from("<svg></svg>").toString("base64")), null);
  assert.equal(decodePicture(`data:image/jpeg;base64,${jpeg(100).toString("base64")}`), null);
  assert.equal(decodePicture(""), null);
  assert.equal(decodePicture(null), null);
});

test("the next picture is due one interval after the last", () => {
  const now = Date.parse("2026-12-24T12:00:00Z");
  assert.equal(secondsUntilNextPicture(null, 60, now), 0);
  assert.equal(secondsUntilNextPicture("2026-12-24T11:30:00Z", 60, now), 1800);
  assert.equal(secondsUntilNextPicture("2026-12-24T11:30:00Z", 120, now), 5400);
  assert.equal(secondsUntilNextPicture("2026-12-24T11:00:30Z", 60, now), 0);
  assert.equal(secondsUntilNextPicture("2026-12-23T11:00:00Z", 60, now), 0);
});

test("the day of fermentation follows the calendar", () => {
  assert.equal(fermentationDay("2026-12-01", "2026-12-01T10:00:00"), 1);
  assert.equal(fermentationDay("2026-12-01", "2026-12-02T00:10:00"), 2);
  assert.equal(fermentationDay("2026-12-01T18:00:00", "2026-12-02T08:00:00"), 2);
  assert.equal(fermentationDay("2026-12-01", "2027-01-01T12:00:00"), 32);
  assert.equal(fermentationDay("2026-12-05", "2026-12-01T10:00:00"), null);
  assert.equal(fermentationDay(null, "2026-12-01T10:00:00"), null);
  assert.equal(fermentationDay("not a date", "2026-12-01T10:00:00"), null);
});
