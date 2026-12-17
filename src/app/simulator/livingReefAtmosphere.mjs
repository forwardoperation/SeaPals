// Closed-form integration of exponentially denser water near the seabed.
// Shared by the Unreal photograph and animated geometry: no volume ray march,
// offscreen colour buffer or extra full-screen draw is required.
// The captured floor keeps its calibrated optical path. Large animals occupy a
// taller geometric column; compress only its upper portion into the clear water
// below the capture camera, without a hard fog cutoff at that camera's height.
export function creatureOpticalHeight(height, cameraHeight = 13.80320930480957) {
  const start = 10, range = Math.max(.001, cameraHeight - start - .35);
  const upper = Math.max(0, height - start);
  return height <= start ? height : start + range * upper / (range + upper);
}

const SURFACE_NEAR_WATER_METERS = 2;
// CPU reference for tuning the same distance law used by the surface-view
// shader. The short near field retains detail; attenuation grows smoothly to
// the full path length instead of giving all creatures a flat colour wash.
export function surfaceWaterTransmission(distance, density = .026, absorption = [1.85, 1.05, .40]) {
  const metres = Number.isFinite(distance) ? Math.max(0, distance) : 0;
  const opticalDepth = metres * metres / (metres + SURFACE_NEAR_WATER_METERS)
    * (Number.isFinite(density) ? Math.max(0, density) : 0);
  return absorption.map(channel => Math.exp(-Math.max(0, channel) * opticalDepth));
}

export const reefAtmosphereShader = `
uniform vec3 reefFogColor, reefFogUpperColor, reefAbsorption;
uniform float reefFogDensity, reefFogFalloff, reefWaterCameraHeight, reefFloorMist;
uniform vec3 reefViewCameraPosition;
uniform float reefCameraView, reefDistanceFogDensity;
vec3 reefWaterAtmosphere(vec3 radiance, vec3 world) {
  if (reefCameraView > .5) {
    vec3 viewPath = world - reefViewCameraPosition;
    float distanceToCamera = length(viewPath);
    float opticalPath = distanceToCamera * distanceToCamera / (distanceToCamera + ${SURFACE_NEAR_WATER_METERS.toFixed(1)});
    vec3 transmission = exp(-reefAbsorption * reefDistanceFogDensity * opticalPath);
    float skyward = clamp(viewPath.y / max(distanceToCamera, .001), 0.0, 1.0);
    vec3 scattering = mix(reefFogColor, reefFogUpperColor, .30 + .40 * skyward);
    return radiance * transmission + scattering * (1.0 - transmission);
  }
  float bottom = clamp(world.y, -12.0, reefWaterCameraHeight);
  float thickness = max(0.0, (exp(-reefFogFalloff * bottom)
    - exp(-reefFogFalloff * reefWaterCameraHeight)) / reefFogFalloff);
  float pathLength = reefWaterCameraHeight - bottom;
  // Clear upper water and a denser near-bed layer are integrated separately.
  // The captured depth field makes lower channels lose contrast more strongly
  // than raised colonies; close animals retain their colour and silhouette.
  float floorLayer = max(0.0, (exp(-.52 * bottom) - exp(-.52 * reefWaterCameraHeight)) / .52);
  float broad = .5 + .5 * sin(world.x * .082 + world.z * .057 + 1.2);
  float bank = .5 + .5 * cos(world.z * .10 - world.x * .063);
  float variation = .86 + .22 * broad + .12 * bank;
  float opticalDepth = (reefFogDensity * (thickness * .58 + pathLength * .42)
    + reefFloorMist * floorLayer) * variation;
  vec3 transmission = exp(-reefAbsorption * opticalDepth);
  vec3 scattering = mix(reefFogColor, reefFogUpperColor, .18 + .35 * broad);
  return radiance * transmission + scattering * (1.0 - transmission);
}`;

export function makeAtmosphereUniforms(T) {
  return {
    reefFogColor: { value: new T.Color('#0c56d7') },
    reefFogUpperColor: { value: new T.Color('#0d78ee') },
    reefAbsorption: { value: new T.Vector3(1.85, 1.05, .40) },
    reefFogDensity: { value: .115 },
    reefFloorMist: { value: .10 },
    reefFogFalloff: { value: .085 },
    reefWaterCameraHeight: { value: 13.80320930480957 },
    reefCoralBleach: { value: 0 },
    reefCoralDisease: { value: 0 },
    reefCameraView: { value: 0 },
    reefViewCameraPosition: { value: new T.Vector3(0, 2.4, 0) },
    reefDistanceFogDensity: { value: .026 },
  };
}

export function createReefAtmosphere({ THREE: T }) {
  const uniforms = makeAtmosphereUniforms(T);
  return {
    uniforms,
    update(theme = {}, arena = 'reef', { cameraView = 'top-down', cameraPosition } = {}) {
      uniforms.reefCameraView.value = cameraView === 'surface' || cameraView === 'platform' ? 1 : 0;
      if (cameraPosition && Number.isFinite(cameraPosition.x) && Number.isFinite(cameraPosition.y) && Number.isFinite(cameraPosition.z)) {
        uniforms.reefViewCameraPosition.value.copy(cameraPosition);
      }
      uniforms.reefCoralBleach.value = typeof theme.bleach === 'number'
        ? Number.isFinite(theme.bleach) ? Math.min(1,Math.max(0,theme.bleach)) : 0
        : theme.bleach ? 1 : 0;
      uniforms.reefCoralDisease.value = typeof theme.disease === 'number'
        ? Number.isFinite(theme.disease) ? Math.min(1,Math.max(0,theme.disease)) : 0
        : theme.disease ? 1 : 0;
      const id = theme.id ?? 'clear-water';
      const murky = id === 'murky-water' || id === 'algae-bloom';
      const unusual = murky || id === 'red-tide' || theme.storm || id === 'bleak-overcast' || id === 'midnight';
      const deep = arena === 'deep' || id === 'midnight';
      const clearReef = !unusual && arena === 'reef';
      uniforms.reefFogColor.value.set(unusual ? theme.water : deep ? '#031b62' : '#0c56d7');
      uniforms.reefFogUpperColor.value.set(unusual ? theme.water : deep ? '#07489c' : '#0d78ee');
      uniforms.reefFogDensity.value = murky ? .25 : theme.storm ? .22 : id === 'red-tide' ? .22
        : arena === 'open-ocean' ? .035 : deep ? .17 : id === 'abundant-sunlight' ? .095 : clearReef ? .115 : .15;
      uniforms.reefFloorMist.value = arena === 'open-ocean' ? 0 : murky || clearReef ? .10 : .055;
      uniforms.reefAbsorption.value.set(murky ? 1.1 : 1.85, clearReef ? 1.05 : .95, murky ? 1.3 : clearReef ? .40 : .46);
      uniforms.reefDistanceFogDensity.value = murky ? .060 : theme.storm ? .050 : id === 'red-tide' ? .050
        : arena === 'open-ocean' ? .020 : deep ? .038 : id === 'abundant-sunlight' ? .022 : .026;
    },
    applyMaterial(material, { bleachable = false, creature = false } = {}) {
      if (!material?.isMaterial || material.isShadowMaterial || material.userData.reefAtmosphere) return;
      material.userData.reefAtmosphere = true;
      const compile = material.onBeforeCompile;
      const cacheKey = material.customProgramCacheKey();
      material.onBeforeCompile = function(shader, renderer) {
        compile.call(this, shader, renderer);
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = `varying vec3 vReefFogWorld;\n${shader.vertexShader}`.replace('#include <project_vertex>', `#include <project_vertex>
vec4 reefFogPosition = vec4(transformed, 1.0);
#ifdef USE_BATCHING
reefFogPosition = batchingMatrix * reefFogPosition;
#endif
#ifdef USE_INSTANCING
reefFogPosition = instanceMatrix * reefFogPosition;
#endif
vReefFogWorld = (modelMatrix * reefFogPosition).xyz;`);
        // The captured image already contains Unreal's tone mapping. Apply
        // identical atmospheric compositing to display-linear radiance here.
        const bleachUniform = bleachable ? 'uniform float reefCoralBleach, reefCoralDisease;\n' : '';
        const beforeFog = bleachable ? 'float reefCoralLuminance = dot(gl_FragColor.rgb,vec3(.2126,.7152,.0722));\n' : '';
        const opticalPosition = creature ? `vec3 reefOpticalWorld = vReefFogWorld;
if (reefCameraView < .5) {
float reefOpticalUpper = max(0.0, reefOpticalWorld.y - 10.0);
float reefOpticalRange = max(.001, reefWaterCameraHeight - 10.0 - .35);
reefOpticalWorld.y = min(reefOpticalWorld.y, 10.0) + reefOpticalRange * reefOpticalUpper / (reefOpticalRange + reefOpticalUpper);
}
` : '';
        const afterFog = bleachable ? `
float reefCoralWaterPath = max(0.0,reefWaterCameraHeight-vReefFogWorld.y);
float reefCoralRelief = .20 + .72 * sqrt(max(reefCoralLuminance,0.0));
vec3 reefPaleCoral = vec3(.82,.87,.90) * reefCoralRelief;
float reefCoralReadability = reefCoralBleach * (.78 - .18 * clamp(reefCoralWaterPath/20.0,0.0,1.0));
gl_FragColor.rgb = mix(gl_FragColor.rgb,reefPaleCoral,reefCoralReadability);
// A brown recolour preserves the source's lit relief instead of multiplying
// brown into a blue albedo map, which turns the colony nearly black.
vec3 reefBrownCoral = vec3(.28,.13,.052) * (.40 + sqrt(max(reefCoralLuminance,0.0)));
gl_FragColor.rgb = mix(gl_FragColor.rgb,reefWaterAtmosphere(reefBrownCoral,vReefFogWorld),reefCoralDisease*.96);
` : '';
        shader.fragmentShader = `varying vec3 vReefFogWorld;\n${bleachUniform}${reefAtmosphereShader}\n${shader.fragmentShader}`
          .replace('#include <colorspace_fragment>', `${beforeFog}${opticalPosition}gl_FragColor.rgb = reefWaterAtmosphere(gl_FragColor.rgb, ${creature ? 'reefOpticalWorld' : 'vReefFogWorld'});\n${afterFog}#include <colorspace_fragment>`);
      };
      material.customProgramCacheKey = () => `${cacheKey}|reef-height-atmosphere-v5|bleach:${bleachable ? 1 : 0}${creature ? '|upper-water-v3' : ''}`;
      material.needsUpdate = true;
    },
  };
}
