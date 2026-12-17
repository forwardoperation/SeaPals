import test from "node:test";
import assert from "node:assert/strict";
import { REEF_VIEW_STORAGE_KEY, readReefViewPreference, writeReefViewPreference, reefCameraViewForArena } from "./livingReefPreferences.mjs";

const storage = () => {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
};

test("view preference defaults safely and round trips through the supplied account storage", () => {
  const first = storage(), second = storage();
  assert.equal(readReefViewPreference(first), "top-down");
  assert.equal(writeReefViewPreference(first, "platform"), true);
  assert.equal(first.getItem(REEF_VIEW_STORAGE_KEY), "platform");
  assert.equal(readReefViewPreference(first), "platform");
  assert.equal(readReefViewPreference(second), "top-down", "A different account never reads the previous account's choice");
  assert.equal(writeReefViewPreference(first, "surface"), false);
  assert.equal(readReefViewPreference(first), "platform");
  assert.equal(writeReefViewPreference(first, "top-down"), true);
  assert.equal(readReefViewPreference(first), "top-down");
});

test("other arenas use top-down without losing the reef preference", () => {
  const saved = storage(); writeReefViewPreference(saved, "platform");
  for (const arena of ["open-ocean", "deep"]) assert.equal(reefCameraViewForArena(readReefViewPreference(saved), arena), "top-down");
  assert.equal(reefCameraViewForArena(readReefViewPreference(saved), "reef"), "platform");
  assert.equal(reefCameraViewForArena("unexpected", "reef"), "top-down");
});

test("unavailable or corrupt optional storage never blocks the scene controls", () => {
  const broken = { getItem() { throw new Error("unavailable"); }, setItem() { throw new Error("unavailable"); } };
  assert.equal(readReefViewPreference(broken), "top-down");
  assert.equal(writeReefViewPreference(broken, "platform"), false);
  assert.equal(readReefViewPreference(null), "top-down");
  assert.equal(writeReefViewPreference(null, "platform"), false);
  assert.equal(readReefViewPreference({ getItem: () => "surface" }), "top-down");
});
