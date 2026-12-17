import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

export const REEF_ASSET_PREFIX = "/models/reef/";
export const reefContentTypes = {
  ".glb": "model/gltf-binary", ".json": "application/json",
  ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".avif": "image/avif",
  ".mp4": "video/mp4", ".webm": "video/webm",
};

export async function reefAssetFiles(publicRoot) {
  async function walk(directory) {
    const files = [];
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const filename = path.join(directory, entry.name);
      if (entry.isDirectory()) files.push(...await walk(filename));
      else if (entry.isFile() && reefContentTypes[path.extname(filename).toLowerCase()]) files.push(filename);
    }
    return files;
  }
  try { return (await walk(path.join(publicRoot, "models/reef"))).sort(); }
  catch (error) { if (error.code === "ENOENT") return []; throw error; }
}

// Every manifest dependency is an explicit local file. Signed Studio URLs and
// remote decoders must be resolved during asset preparation, never on-device.
export function reefManifestPaths(manifest) {
  assert.equal(manifest?.version, 1, "Unsupported living reef manifest version.");
  assert.ok(Array.isArray(manifest.models), "The living reef manifest needs a models array.");
  const paths = new Set([`${REEF_ASSET_PREFIX}manifest.json`]);
  function visit(value) {
    if (Array.isArray(value)) { value.forEach(visit); return; }
    if (!value || typeof value !== "object") return;
    for (const [key, child] of Object.entries(value)) {
      if (["url", "videoUrl", "metadata"].includes(key) && child != null) {
        assert.ok(typeof child === "string" && child.startsWith(REEF_ASSET_PREFIX)
          && !/[\\%?#\x00-\x20]/.test(child)
          && !child.slice(1).split("/").some(segment => !segment || segment === "." || segment === "..")
          && reefContentTypes[path.posix.extname(child).toLowerCase()],
        `Reef dependencies must be local files under ${REEF_ASSET_PREFIX}: ${key}`);
        paths.add(child);
      } else visit(child);
    }
  }
  visit(manifest);
  for (const model of manifest.models) assert.ok(model?.url?.endsWith(".glb"), "Reef creature and coral models must use self-contained GLB files.");
  return paths;
}

export function validateOfflineGlb(bytes, label = "reef model") {
  assert.ok(bytes.length >= 20 && bytes.readUInt32LE(0) === 0x46546c67, `Invalid GLB: ${label}`);
  assert.equal(bytes.readUInt32LE(4), 2, `Unsupported GLB version: ${label}`);
  assert.equal(bytes.readUInt32LE(8), bytes.length, `Truncated GLB: ${label}`);
  let offset = 12, model, binaryLength = 0;
  while (offset < bytes.length) {
    assert.ok(offset + 8 <= bytes.length, `Truncated GLB chunk header: ${label}`);
    const length = bytes.readUInt32LE(offset), type = bytes.readUInt32LE(offset + 4);
    assert.ok(length % 4 === 0 && offset + 8 + length <= bytes.length, `Invalid GLB chunk length: ${label}`);
    if (offset === 12) {
      assert.equal(type, 0x4e4f534a, `Missing first GLB JSON chunk: ${label}`);
      model = JSON.parse(bytes.subarray(offset + 8, offset + 8 + length).toString("utf8"));
    } else if (type === 0x004e4942) {
      assert.equal(binaryLength, 0, `Multiple GLB binary chunks: ${label}`);
      binaryLength = length;
    }
    offset += 8 + length;
  }
  assert.equal(model?.asset?.version, "2.0", `Unsupported glTF asset version: ${label}`);
  const compressed = new Set(["EXT_meshopt_compression", "KHR_draco_mesh_compression", "KHR_texture_basisu"]);
  assert.ok(![...(model.extensionsUsed ?? []), ...(model.extensionsRequired ?? [])].some(extension => compressed.has(extension)),
    `Decode model compression before bundling; runtime decoders are not included: ${label}`);
  for (const [index, buffer] of (model.buffers ?? []).entries()) {
    assert.ok(Number.isSafeInteger(buffer.byteLength) && buffer.byteLength >= 0, `Invalid GLB buffer length: ${label}`);
    assert.ok(!buffer.uri || /^data:[^,]*,/.test(buffer.uri), `GLB requires an external buffer: ${label}`);
    if (!buffer.uri) assert.ok(index === 0 && binaryLength >= buffer.byteLength && binaryLength - buffer.byteLength <= 3, `Incomplete embedded GLB buffer: ${label}`);
  }
  for (const view of model.bufferViews ?? []) {
    const buffer = model.buffers?.[view.buffer], start = view.byteOffset ?? 0;
    assert.ok(buffer && Number.isSafeInteger(start) && start >= 0 && Number.isSafeInteger(view.byteLength)
      && view.byteLength >= 0 && start + view.byteLength <= buffer.byteLength, `GLB buffer view exceeds its data: ${label}`);
  }
  for (const image of model.images ?? []) {
    assert.ok(!image.uri || /^data:[^,]*,/.test(image.uri), `GLB requires an external image: ${label}`);
    assert.ok(image.uri || Number.isInteger(image.bufferView) && model.bufferViews?.[image.bufferView], `GLB image has no embedded data: ${label}`);
  }
  return model;
}

export async function validateReefBundle(dist, manifestPaths) {
  const manifestPath = `${REEF_ASSET_PREFIX}manifest.json`;
  assert.ok(manifestPaths.has(manifestPath), "The living reef manifest is missing from the offline bundle.");
  const manifest = JSON.parse(await readFile(path.join(dist, manifestPath.slice(1)), "utf8"));
  for (const asset of reefManifestPaths(manifest)) assert.ok(manifestPaths.has(asset), `Missing offline reef dependency: ${asset}`);
  const models = [...manifestPaths].filter(asset => asset.startsWith(REEF_ASSET_PREFIX) && asset.endsWith(".glb"));
  assert.ok(models.length > 0, "The living reef models are missing from the offline bundle.");
  for (const asset of models) validateOfflineGlb(await readFile(path.join(dist, asset.slice(1))), asset);
  return models.length;
}
