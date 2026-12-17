// Re-encode the inspected original Unreal caustic map; no generated imagery.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import sharp from 'sharp';

const root = process.cwd();
const source = path.join(root, 'artifacts/reef-lighting/T_Caustics_BC.png');
const report = JSON.parse(await readFile(path.join(root, 'artifacts/reef-lighting/source-lighting.json'), 'utf8'));
const output = path.join(root, 'public/models/reef/moorea-caustics.webp');
await mkdir(path.dirname(output), { recursive: true });
const sourceBytes = await readFile(source);
const dimensions = await sharp(sourceBytes).metadata();
const encoded = await sharp(sourceBytes).resize(1024, 1024, { kernel: 'lanczos3' }).webp({ lossless: true, effort: 6 }).toBuffer();
await writeFile(output, encoded);

const caustic = report.materials.find(material => material.path.startsWith('/Game/Materials/M_Caustics.'));
const panners = caustic.nodes.filter(node => node.class === 'MaterialExpressionPanner');
const light = report.lights.find(light => light.properties.light_function_material === caustic.path);
const shaft = report.materials.find(material => material.path.startsWith('/Game/UnderwaterLighting/M_PP_UnderwaterLightShafts.'));
const shaftCode = shaft.nodes.find(node => node.class === 'MaterialExpressionCustom').properties.code;
const [pitch, yaw] = light.rotation.map(angle => angle * Math.PI / 180);
const metadata = {
  sourceProject: 'Ocean', sourceMap: '/Game/CinematicReef/Maps/Moorea_ForeReef', sourceAssetsSaved: false,
  sourceMaterial: caustic.path, sourceTexture: '/Game/Textures/T_Caustics_BC.T_Caustics_BC',
  texture: { url: '/models/reef/moorea-caustics.webp', width: 1024, height: 1024, colorSpace: 'srgb', wrap: 'repeat',
    bytes: encoded.length, sha256: createHash('sha256').update(encoded).digest('hex'),
    sourceDimensions: [dimensions.width, dimensions.height], sourceSha256: createHash('sha256').update(sourceBytes).digest('hex'),
    conversion: 'Original Unreal PNG resized with Lanczos3 to 1024 square, then lossless WebP encoding' },
  caustics: {
    formula: '20 * T(uv + time*pan[0]) * T(uv + time*pan[1]) * T(uv + time*pan[2])',
    panUvPerSecond: panners.map(node => [node.properties.speed_x, node.properties.speed_y]),
    strengthParameter: { name: 'cas', value: 20 },
    sampleColorSpace: 'Decode sRGB to linear before multiplying the three samples',
    lightFunctionScaleCm: light.properties.light_function_scale,
    lightRotationPitchYawRollDegrees: light.rotation,
    planeAxesWorld: { u: [-Math.sin(pitch)*Math.cos(yaw), -Math.sin(pitch)*Math.sin(yaw), Math.cos(pitch)], v: [-Math.sin(yaw), Math.cos(yaw), 0] },
    projection: 'Directional-light local Z/Y plane divided by 1024 cm; all material UV channels share this projected coordinate. Global UV phase depends on the light origin.',
    purpose: 'Modulates incident sunlight in Unreal. Client compositing is an approximation; do not describe it as Unreal volumetric relighting.'
  },
  directionalLight: light,
  nativeFog: report.fog,
  sourceShaftMaterial: { path: shaft.path, instance: report.shaftInstance,
    boundInAuditedPostProcessVolumes: false, customHlsl: shaftCode,
    note: 'The available source shaft material is not bound in the audited saved postprocess volumes. Native volumetric fog is enabled; screen-space light-shaft bloom and occlusion flags are disabled.' },
};
await writeFile(path.join(root, 'public/models/reef/moorea-lighting.json'), JSON.stringify(metadata, null, 2) + '\n');
console.log(JSON.stringify({ file: output, bytes: encoded.length, sourceDimensions: [dimensions.width, dimensions.height], sha256: metadata.texture.sha256 }));
