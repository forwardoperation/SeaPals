import { reefCausticShader, makeCausticUniforms, causticStrength, updateCausticSwell } from './livingReefCaustics.mjs';
import { reefAtmosphereShader, makeAtmosphereUniforms } from './livingReefAtmosphere.mjs';
import { stormLightning } from './livingReefWeather.mjs';

/** One locally rendered, gently refracted image of the actual Unreal arena. */
export function createReefBackdrop({ THREE: T, scene, onStatus = () => {}, causticUniforms, atmosphereUniforms }) {
  let disposed = false, request = 0, requestedVisible = true;
  let sourceAspect = 1, viewportAspect = 1;
  let heightPixels = null, heightWidth = 0, heightHeight = 0;
  const cache = new Map();
  const loader = new T.TextureLoader();
  const uniforms = {
    ...(causticUniforms??makeCausticUniforms()),
    ...(atmosphereUniforms??makeAtmosphereUniforms(T)),
    heightMap: { value: null },
    heightReady: { value: 0 },
    heightRange: { value: new T.Vector2(0, 0) },
    image: { value: null },
    crop: { value: new T.Vector2(1, 1) },
    time: { value: 0 },
    distortion: { value: 0 },
    caustic: { value: 0 },
    causticGlow: { value: 0 },
    brightness: { value: 1 },
    lightning: { value: 0 },
    tint: { value: new T.Color('#087b8c') },
    tintAmount: { value: 0 },
    haze: { value: 0 },
  };
  const geometry = new T.PlaneGeometry(1, 1);
  const material = new T.ShaderMaterial({
    uniforms,
    toneMapped: false,
    fog: false,
    // A flat image must not occlude geometry anchored below its reference plane.
    // Terrain depth is supplied separately by the height-field shadow receiver.
    depthWrite: false,
    depthTest: false,
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWaterWorld;
      void main() {
        vUv = uv;
        vWaterWorld=(modelMatrix*vec4(position,1.0)).xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      ${reefCausticShader}
      ${reefAtmosphereShader}
      uniform sampler2D image;
      uniform sampler2D heightMap;
      uniform float heightReady;
      uniform vec2 heightRange;
      uniform vec2 crop;
      uniform float time, distortion, caustic, causticGlow, brightness, lightning, tintAmount, haze;
      uniform vec3 tint;
      varying vec2 vUv;
      varying vec3 vWaterWorld;
      void main() {
        vec2 p = vUv;
        vec2 flow = vec2(
          sin(p.y * 13.0 + time * .32) + .35 * sin(p.x * 23.0 - time * .23),
          cos(p.x * 11.0 - time * .29) + .35 * sin(p.y * 19.0 + time * .21)
        );
        vec2 sourceUv = (p - .5 + flow * distortion) * crop + .5;
        // The source texture is sRGB. WebGL decodes it to linear automatically;
        // only the final output encoding is applied, without ACES tone mapping.
        vec3 base = texture2D(image, sourceUv).rgb;
        float luminance = dot(base, vec3(.2126, .7152, .0722));
        vec3 colored = tint * luminance / max(dot(tint, vec3(.2126, .7152, .0722)), .02);
        base = mix(base, colored, tintAmount);
        base = mix(base, tint, haze);
        vec3 surface = vWaterWorld;
        surface.y = heightReady > .5 ? mix(heightRange.x, heightRange.y, texture2D(heightMap, sourceUv).r) : 0.0;
        float light = reefWaterCaustic(surface);
        base *= brightness * .82 * (1.0 + (light * .9 - .1) * caustic);
        base += vec3(.012,.022,.035)*light*caustic;
        base = reefWaterAtmosphere(base, surface);
        // Scattered sun glints retain a little of the source's warm cream light
        // after the blue water column has attenuated the reflected reef colour.
        float sunReach = exp(-max(0.0,reefWaterCameraHeight-surface.y)*.035);
        base += vec3(.86,.75,.56)*light*caustic*causticGlow*sunReach;
        // A strike lights both the suspended water and the reef in the same frame.
        base = base * (1.0 + lightning * .72) + vec3(.22,.39,.58) * lightning * .30;
        gl_FragColor = vec4(max(base, vec3(0.0)), 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new T.Mesh(geometry, material);
  mesh.name = 'UnrealArenaBackdrop';
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = -.05;
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  scene.add(mesh);

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const refreshVisibility = () => { mesh.visible = !disposed && requestedVisible && !!uniforms.image.value; };
  function cropToCover() {
    // Two percent zoom leaves a one percent border for refraction. Distortion
    // is bounded below that border, including the strongest hurricane setting.
    uniforms.crop.value.set(
      Math.min(1, viewportAspect / sourceAspect) / 1.02,
      Math.min(1, sourceAspect / viewportAspect) / 1.02,
    );
  }
  function releaseTexture(texture) {
    texture.dispose();
    texture.source?.data?.close?.();
  }
  function load(url, data = false) {
    if (cache.has(url)) return cache.get(url).promise;
    const entry = { texture: null, promise: null };
    entry.promise = new Promise(resolve => {
      loader.load(url, texture => {
        if (disposed) { releaseTexture(texture); resolve(null); return; }
        texture.colorSpace = data ? T.NoColorSpace : T.SRGBColorSpace;
        texture.wrapS = texture.wrapT = T.ClampToEdgeWrapping;
        texture.minFilter = T.LinearFilter;
        texture.magFilter = T.LinearFilter;
        texture.generateMipmaps = false;
        texture.needsUpdate = true;
        entry.texture = texture;
        resolve(texture);
      }, undefined, () => {
        if (cache.get(url) === entry) cache.delete(url);
        resolve(null);
      });
    });
    cache.set(url, entry);
    return entry.promise;
  }

  return {
    async setFrame(frame) {
      const version = ++request;
      if (disposed || !frame?.url) return false;
      const [texture, heightTexture] = await Promise.all([
        load(frame.url), frame.heightField?.url ? load(frame.heightField.url, true) : null,
      ]);
      if (disposed || version !== request) return false;
      if (!texture) { onStatus('fallback'); return false; }
      const width = Number(frame.width) || texture.image?.naturalWidth || texture.image?.width || 1;
      const height = Number(frame.height) || texture.image?.naturalHeight || texture.image?.height || 1;
      sourceAspect = Math.max(1, width) / Math.max(1, height);
      uniforms.image.value = texture;
      uniforms.heightMap.value = heightTexture;
      uniforms.heightReady.value = heightTexture ? 1 : 0;
      uniforms.heightRange.value.set(frame.heightField?.minHeightMeters ?? 0, frame.heightField?.maxHeightMeters ?? 0);
      heightPixels = null;
      if (heightTexture?.image && typeof document !== 'undefined') {
        const canvas = document.createElement('canvas');
        canvas.width = heightWidth = heightTexture.image.width;
        canvas.height = heightHeight = heightTexture.image.height;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        context.drawImage(heightTexture.image, 0, 0);
        heightPixels = context.getImageData(0, 0, heightWidth, heightHeight).data;
      }
      cropToCover();
      refreshVisibility();
      onStatus('ready');
      return true;
    },
    resize(worldWidth, worldDepth) {
      if (disposed || !(worldWidth > 0) || !(worldDepth > 0)) return;
      viewportAspect = worldWidth / worldDepth;
      mesh.scale.set(worldWidth, worldDepth, 1);
      cropToCover();
    },
    update({ theme = {}, clock = 0, moving = false, arena = 'reef' } = {}) {
      if (disposed) return;
      const id = theme.id ?? 'clear-water';
      const current = clamp(Number(theme.current) || 0, 0, 3.4);
      uniforms.time.value = Number.isFinite(clock) ? clock : 0;
      uniforms.distortion.value = moving ? .00065 + current * .0011 : 0;
      // Reduced motion freezes the light pattern with the clock; it need not
      // remove the underwater lighting from the still frame.
      uniforms.caustic.value = arena === 'open-ocean' ? 0 : causticStrength(theme,arena);
      uniforms.causticGlow.value = arena !== 'reef' || theme.storm || ['murky-water','algae-bloom','red-tide','midnight','bleak-overcast'].includes(id) ? 0 : .09;
      uniforms.reefCausticTime.value = uniforms.time.value;
      updateCausticSwell(uniforms,theme,uniforms.time.value);
      uniforms.lightning.value = stormLightning(uniforms.time.value,moving,!!theme.storm);
      const baseBrightness = arena === 'deep' ? .9 : arena === 'open-ocean' ? 2 : 2.2;
      uniforms.brightness.value = clamp((theme.brightness ?? baseBrightness) / baseBrightness, .3, 1.4);
      uniforms.tint.value.set(theme.water ?? '#087b8c');
      uniforms.tintAmount.value = id === 'red-tide' ? .88 : id === 'murky-water' ? .68
        : id === 'algae-bloom' ? .55 : id === 'midnight' ? .65 : theme.storm ? .5
          : id === 'bleak-overcast' ? .4 : arena === 'reef' ? .08 : 0;
      uniforms.haze.value = 0; // Depth/height atmosphere replaces the flat veil.
      refreshVisibility();
    },
    setVisible(value) { requestedVisible = !!value; refreshVisibility(); },
    heightAt(x, z, width, depth) {
      if (!heightPixels) return 0;
      const u = x / width * uniforms.crop.value.x + .5;
      const v = .5 + z / depth * uniforms.crop.value.y;
      const px = clamp(u * heightWidth - .5, 0, heightWidth - 1), py = clamp(v * heightHeight - .5, 0, heightHeight - 1);
      const left = Math.floor(px), top = Math.floor(py), right = Math.min(left + 1, heightWidth - 1), bottom = Math.min(top + 1, heightHeight - 1);
      const sample = (a,b) => heightPixels[(b * heightWidth + a) * 4] / 255;
      const mix = (a,b,t) => a + (b-a)*t;
      const value = mix(mix(sample(left,top),sample(right,top),px-left),mix(sample(left,bottom),sample(right,bottom),px-left),py-top);
      return mix(uniforms.heightRange.value.x, uniforms.heightRange.value.y, value);
    },
    get visible() { return mesh.visible; },
    set visible(value) { requestedVisible = !!value; refreshVisibility(); },
    dispose() {
      if (disposed) return;
      disposed = true;
      ++request;
      scene.remove(mesh);
      geometry.dispose();
      material.dispose();
      for (const entry of cache.values()) if (entry.texture) releaseTexture(entry.texture);
      cache.clear();
      uniforms.image.value = null;
      heightPixels = null;
    },
  };
}
