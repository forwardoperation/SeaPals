import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const usage = "npm run mobile:archive -- --team <Apple Team ID> --build <build number> [--allow-provisioning-updates]";

export function parseArchiveOptions(args) {
  const { values } = parseArgs({ args, options: {
    team: { type: "string" },
    build: { type: "string" },
    "allow-provisioning-updates": { type: "boolean", default: false },
    help: { type: "boolean", short: "h" },
  } });
  if (values.help) return values;
  if (!/^[A-Z0-9]{10}$/.test(values.team ?? "")) {
    throw new Error("Supply your 10-character Apple Developer Team ID with --team.");
  }
  if (!/^\d+(?:\.\d+){0,2}$/.test(values.build ?? "")) {
    throw new Error("Supply --build as one to three period-separated integers, for example 2 or 2.1.");
  }
  return values;
}

export function checkAppInfo(info, appId, build) {
  if (info.CFBundleIdentifier !== appId) {
    throw new Error(`The archived bundle ID ${info.CFBundleIdentifier} must match ${appId} in capacitor.config.json.`);
  }
  if (info.CFBundleVersion !== build) throw new Error(`The archived build number must be ${build}.`);
  if (!info.CFBundleSupportedPlatforms?.includes("iPhoneOS")) {
    throw new Error("The archive must contain an iOS device build.");
  }
  if (!info.UIDeviceFamily?.includes(1) || !info.UIDeviceFamily.includes(2)) {
    throw new Error("The archive must support both iPhone and iPad.");
  }
}

function archive(args) {
  const options = parseArchiveOptions(args);
  if (options.help) {
    console.log(usage);
    return;
  }
  if (process.platform !== "darwin") throw new Error("The signed archive requires macOS and Xcode.");

  const { appId } = JSON.parse(readFileSync(path.join(root, "apps/mobile/capacitor.config.json"), "utf8"));
  const xcodeDir = path.join(homedir(), "Library/Developer/Xcode");
  const archiveDir = path.join(xcodeDir, "Archives", new Date().toISOString().slice(0, 10));
  const archiveName = `SeaRealm-${options.build}-${randomUUID()}.xcarchive`;
  const archivePath = path.join(archiveDir, archiveName);
  // Add the archive to Organizer only after the signed product passes verification.
  const stagingPath = path.join(xcodeDir, archiveName);
  const run = (executable, args) => execFileSync(executable, args, { cwd: root, stdio: "inherit" });
  run("npm", ["--prefix", root, "run", "mobile:ios"]);
  mkdirSync(archiveDir, { recursive: true });
  console.log(`Archiving ${appId} build ${options.build} at ${stagingPath}`);
  run("xcodebuild", [
    "-project", "apps/mobile/ios/App/App.xcodeproj",
    "-scheme", "App",
    "-configuration", "Release",
    "-destination", "generic/platform=iOS",
    "-archivePath", stagingPath,
    ...(options["allow-provisioning-updates"] ? ["-allowProvisioningUpdates"] : []),
    `DEVELOPMENT_TEAM=${options.team}`,
    `CURRENT_PROJECT_VERSION=${options.build}`,
    "CODE_SIGNING_ALLOWED=YES",
    "CODE_SIGNING_REQUIRED=YES",
    "archive",
  ]);

  const appPath = path.join(stagingPath, "Products/Applications/App.app");
  const info = JSON.parse(execFileSync("plutil", ["-convert", "json", "-o", "-", path.join(appPath, "Info.plist")], { encoding: "utf8" }));
  checkAppInfo(info, appId, options.build);
  run("codesign", ["--verify", "--strict", "-R", `=anchor apple generic and certificate leaf[subject.OU] = "${options.team}"`, appPath]);
  renameSync(stagingPath, archivePath);
  console.log(`Verified SeaRealm ${info.CFBundleShortVersionString} (${options.build}). Open the archive in Xcode Organizer to distribute it.\n${archivePath}`);
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    archive(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
