import assert from "node:assert/strict";
import { test } from "node:test";
import { isFirstLaunchHome } from "../scripts/ios-home-screen.mjs";

test("first launch recognizes the lesson heading or action across OCR lines", () => {
  assert.ok(isFirstLaunchHome(["RANKED", "CASUAL", "LEARN", "Build Your", "First Reef", "Card Dex"]));
  assert.ok(isFirstLaunchHome(["Ranked", "START", "LESSON ›", "Card", "Dex"]));
});

test("loading, old ranked home and incomplete screens cannot pass the launch check", () => {
  assert.equal(isFirstLaunchHome(["Preparing your reef…", "Ranked", "Start lesson", "Card Dex"]), false);
  assert.equal(isFirstLaunchHome(["Ranked", "Tidepool", "Card Dex"]), false);
  assert.equal(isFirstLaunchHome(["Start lesson", "Card Dex"]), false);
  assert.equal(isFirstLaunchHome(["Ranked", "Build Your First Reef"]), false);
});
