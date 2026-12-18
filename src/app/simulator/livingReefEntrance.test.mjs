import test from "node:test";
import assert from "node:assert/strict";
import { createEntranceGate } from "./livingReefEntrance.mjs";

const actor = (id, arriving = true) => ({ entry: { id, cardId: "reef-shark" }, pose: { arriving } });
const available = () => true;
function fixture() {
  const changes = [], gate = createEntranceGate(active => changes.push(active));
  const records = new Map([["a", actor("a")], ["b", actor("b", false)]]);
  const sync = (newIds, enabled = true, canSwim = available) =>
    gate.sync(new Set(newIds), [...records.values()].map(record => record.entry), enabled, canSwim, 0);
  return { changes, records, gate, sync };
}

test("the new instance must finish turning, even with a settled duplicate already swimming", () => {
  const { changes, records, gate, sync } = fixture();
  sync([]);
  assert.deepEqual(changes, []);
  sync(["a"]);
  sync([]);
  gate.frame(records, available, 5);
  records.get("a").pose.arriving = false;
  gate.frame(records, available, 5.1);
  assert.deepEqual(changes, [true]);
  gate.frame(records, available, 5.27);
  gate.frame(records, available, 10);
  assert.deepEqual(changes, [true, false]);
});

test("a poll containing two arrivals waits for both and releases when the remaining one leaves", () => {
  const { changes, records, gate, sync } = fixture();
  sync(["a","b"]);
  gate.frame(records, available, 0);
  gate.frame(records, available, .5);
  assert.deepEqual(changes, [true]);
  records.delete("a");
  sync([]);
  assert.deepEqual(changes, [true, false]);
});

test("hidden, unsupported, failed or skipped entrances never trap a decision or replay it", () => {
  const { changes, records, gate, sync } = fixture();
  sync(["a"], false);
  sync(["a"], true, () => false);
  assert.deepEqual(changes, []);
  sync(["a"]);
  gate.frame(records, () => false, 1.6);
  gate.frame(records, available, 3);
  sync(["b"]);
  gate.clear();
  gate.clear();
  sync([]);
  assert.deepEqual(changes, [true, false, true, false]);
});
