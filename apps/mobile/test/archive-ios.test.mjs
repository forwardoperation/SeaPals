import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PNG } from "pngjs";
import { checkAppInfo, parseArchiveOptions } from "../scripts/archive-ios.mjs";

const appId = "com.searealm.simulator";
const team = "ABCDE12345";
const build = "2.1";
const appInfo = {
  CFBundleIdentifier: appId,
  CFBundleVersion: build,
  CFBundleSupportedPlatforms: ["iPhoneOS"],
  UIDeviceFamily: [1, 2],
};

test("the iOS asset catalog has an opaque 1024-pixel App Store icon", async () => {
  const catalog = new URL("../ios/App/App/Assets.xcassets/AppIcon.appiconset/", import.meta.url);
  const { images } = JSON.parse(await readFile(new URL("Contents.json", catalog), "utf8"));
  const icon = images.find((image) => image.size === "1024x1024" && image.platform === "ios");
  const png = PNG.sync.read(await readFile(new URL(icon.filename, catalog)));
  assert.equal(png.width, 1024);
  assert.equal(png.height, 1024);
  assert.equal(png.alpha, false);
});

test("the developer selects the signing team, build and provisioning behavior", () => {
  const args = ["--team", team, "--build", build];
  const options = parseArchiveOptions(args);
  assert.equal(options.team, team);
  assert.equal(options.build, build);
  assert.equal(options["allow-provisioning-updates"], false);
  assert.equal(parseArchiveOptions([...args, "--allow-provisioning-updates"])["allow-provisioning-updates"], true);
  assert.throws(() => parseArchiveOptions(["--build", "2"]), /Team ID/);
  assert.throws(() => parseArchiveOptions(["--team", team]), /--build/);
  assert.throws(() => parseArchiveOptions(["--team", team, "--build", "2.1-beta"]), /--build/);
});

test("the checked archive has the configured identity, requested build and both physical device families", () => {
  assert.doesNotThrow(() => checkAppInfo(appInfo, appId, build));
  assert.throws(() => checkAppInfo(appInfo, "com.example.other", build), /bundle ID/);
  assert.throws(() => checkAppInfo(appInfo, appId, "3"), /build number/);
  assert.throws(() => checkAppInfo({ ...appInfo, CFBundleSupportedPlatforms: ["iPhoneSimulator"] }, appId, build), /iOS device/);
  for (const UIDeviceFamily of [[1], [2]]) {
    assert.throws(() => checkAppInfo({ ...appInfo, UIDeviceFamily }, appId, build), /iPhone and iPad/);
  }
});
