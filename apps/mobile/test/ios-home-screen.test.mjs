import assert from "node:assert/strict";
import { test } from "node:test";
import { isFirstLaunchHome } from "../scripts/ios-home-screen.mjs";

test("first launch recognizes the account gate across OCR lines", () => {
  assert.ok(isFirstLaunchHome(["Welcome to", "SeaRealm", "Email address", "Send", "code ›"]));
});

test("loading, old ranked home and incomplete screens cannot pass the launch check", () => {
  assert.equal(isFirstLaunchHome(["Preparing your reef…", "Welcome to SeaRealm", "Email address", "Send code"]), false);
  assert.equal(isFirstLaunchHome(["Ranked", "Start lesson", "Card Dex"]), false);
  assert.equal(isFirstLaunchHome(["Welcome to SeaRealm", "Email address"]), false);
  assert.equal(isFirstLaunchHome(["Ranked", "Tidepool", "Card Dex"]), false);
  assert.equal(isFirstLaunchHome(["Start lesson", "Card Dex"]), false);
  assert.equal(isFirstLaunchHome(["Ranked", "Build Your First Reef"]), false);
});
