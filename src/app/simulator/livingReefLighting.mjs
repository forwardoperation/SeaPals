import { stormLightning, waterSwell } from './livingReefWeather.mjs';

// Metre-scale pools and suspended light travel along Moorea's actual sun basis.
// Two regular draw calls; turbulent suspended sediment adds one fine-grain draw.
const beamField = `
  float shaft(vec2 q, float center, float width, float phase) {
    float drift = sin(time * .12 + phase) * 4.2 + sin(time * .057 + phase * 1.7) * 1.7;
    float bend = sin(q.y * .075 + time * .14 + phase) * .9;
    float across = q.x - center - drift - bend;
    float spread = width * (1.0 + diffusion * .8) + max(q.y + 18.0, 0.0) * .032;
    float core = exp(-.5 * across * across / (spread * spread));
    float skirt = exp(-.12 * across * across / (spread * spread));
    float cloudOpening = pow(.5 + .5 * sin(time * .23 + phase), 1.8);
    float along = q.y - sin(time * .13 + phase) * 10.0;
    float pool = exp(-along * along / (2.0 * 18.0 * 18.0));
    float reach = 1.0 - smoothstep(8.0, 42.0 - diffusion * 14.0, q.y);
    // Crossing surface waves split a broad pool into changing soft filaments.
    // Dust samples this identical field, so flecks brighten inside the rays.
    float split=spread*(.32+.15*sin(time*.27+phase));
    float inner=(across-split)/(spread*.32),outer=(across+split)/(spread*.5);
    float filaments=.28+.46*exp(-.5*inner*inner)+.30*exp(-.5*outer*outer);
    return (core * filaments * .94 + skirt * .06) * pool * reach * (.035 + .965 * cloudOpening);
  }
  float lightField(vec2 p) {
    // p is screen-right/screen-up in metres, not aspect-distorted UV space.
    vec2 q = vec2(dot(p,vec2(.616,.788)),dot(p,vec2(-.788,.616)));
    float span = min(46.0,max(worldSize.x,worldSize.y));
    return shaft(q,-span*.23,2.4,.8)*.82
      + shaft(q,span*.04,3.7,3.0)*.74
      + shaft(q,span*.30,2.9,5.1)*.62;
  }
`;

export function createReefLighting({ THREE: T, scene }) {
  let disposed = false, initialized = false;
  const uniforms = {
    worldSize: { value: new T.Vector2(32, 48) },
    time: { value: 0 },
    diffusion: { value: 0 },
    strength: { value: .18 },
    lightColor: { value: new T.Color('#daf9ed') },
    dustStrength: { value: .24 },
    current: { value: .16 },
    pixelRatio: { value: Math.min(globalThis.devicePixelRatio || 1, 1.5) },
    lightning: { value: 0 },
    sedimentStrength: { value: 0 },
    sedimentSwell: { value: new T.Vector3(0,0,1) },
    sedimentColor: { value: new T.Color('#9aaea9') },
  };
  const common = `
    uniform vec2 worldSize;
    uniform float time, diffusion, strength, dustStrength, current, pixelRatio, lightning, sedimentStrength;
    uniform vec3 lightColor, sedimentColor, sedimentSwell;
  `;
  const shaftMaterial = new T.ShaderMaterial({
    uniforms,
    transparent: true,
    blending: T.AdditiveBlending,
    depthWrite: false,
    depthTest: false,
    toneMapped: false,
    fog: false,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `${common}
      varying vec2 vUv;
      ${beamField}
      void main() {
        vec2 p = (vUv - .5) * worldSize;
        float field = lightField(p);
        // No full-screen white veil: clear spaces remain transparent between
        // beams, while diffusion softly broadens the light in murky water.
        float opacity = min(.42, field * strength);
        gl_FragColor = vec4(lightColor, opacity);
        #include <colorspace_fragment>
      }
    `,
  });
  const shaftGeometry = new T.PlaneGeometry(1, 1);
  const shafts = new T.Mesh(shaftGeometry, shaftMaterial);
  shafts.name = 'UnderwaterLightShafts';
  shafts.position.y = 46;
  shafts.rotation.x = -Math.PI / 2;
  shafts.scale.set(32, 48, 1);
  shafts.frustumCulled = false;
  shafts.renderOrder = 20;
  scene.add(shafts);

  const count = 100, positions = new Float32Array(count * 3), seeds = new Float32Array(count);
  const random = n => { const value = Math.sin(n * 127.1 + 311.7) * 43758.5453; return value - Math.floor(value); };
  for (let i = 0; i < count; i++) {
    positions.set([random(i * 4) - .5, 21 + random(i * 4 + 1) * 8, random(i * 4 + 2) - .5], i * 3);
    seeds[i] = random(i * 4 + 3);
  }
  const dustGeometry = new T.BufferGeometry();
  dustGeometry.setAttribute('position', new T.BufferAttribute(positions, 3));
  dustGeometry.setAttribute('seed', new T.BufferAttribute(seeds, 1));
  const dustMaterial = new T.ShaderMaterial({
    uniforms,
    transparent: true,
    blending: T.AdditiveBlending,
    depthWrite: false,
    depthTest: false,
    toneMapped: false,
    fog: false,
    vertexShader: `${common}
      attribute float seed;
      varying float vIntensity;
      ${beamField}
      void main() {
        float drift = time * (.0016 + current * .0007);
        vec3 p = position;
        p.x = (fract(p.x + .5 + drift + sin(time * .11 + seed * 37.0) * .008) - .5) * worldSize.x;
        p.z = (fract(p.z + .5 + drift * .63) - .5) * worldSize.y;
        p.y += sin(time * .17 + seed * 19.0) * .25;
        p.xz = (p.xz - sedimentSwell.xy * .7) / sedimentSwell.z;
        vec2 projected = vec2(p.x, -p.z);
        float illuminated = min(1.0, lightField(projected));
        vIntensity = (.07 + illuminated * .93) * dustStrength;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (1.15 + seed * 1.8) * pixelRatio;
      }
    `,
    fragmentShader: `${common}
      varying float vIntensity;
      void main() {
        float radius = length(gl_PointCoord - .5) * 2.0;
        float softness = exp(-radius * radius * 3.6) * (1.0 - smoothstep(.7, 1.0, radius));
        gl_FragColor = vec4(lightColor, vIntensity * softness);
        #include <colorspace_fragment>
      }
    `,
  });
  const dust = new T.Points(dustGeometry, dustMaterial);
  dust.name = 'IlluminatedWaterDust';
  dust.frustumCulled = false;
  dust.renderOrder = 21;
  scene.add(dust);

  const sedimentCount = 420;
  const sedimentPositions = new Float32Array(sedimentCount * 3), sedimentSeeds = new Float32Array(sedimentCount);
  for (let i = 0; i < sedimentCount; i++) {
    sedimentPositions.set([random(i * 7 + 900) - .5, 1.5 + random(i * 7 + 903) * 11, random(i * 7 + 901) - .5], i * 3);
    sedimentSeeds[i] = random(i * 7 + 902);
  }
  const sedimentGeometry = new T.BufferGeometry();
  sedimentGeometry.setAttribute('position',new T.BufferAttribute(sedimentPositions,3));
  sedimentGeometry.setAttribute('seed',new T.BufferAttribute(sedimentSeeds,1));
  const sedimentMaterial = new T.ShaderMaterial({
    uniforms,transparent:true,blending:T.NormalBlending,depthWrite:false,depthTest:true,toneMapped:false,fog:false,
    vertexShader: `${common}
      attribute float seed;
      varying float vSeed, vLife, vDepth;
      void main() {
        vSeed=seed;
        vec3 p=position;
        p.y=1.5+mod(p.y-1.5-time*(.018+seed*.024)+110.0,11.0);
        vDepth=clamp((p.y-1.5)/11.0,0.0,1.0);
        vec2 positionMeters=p.xz*worldSize;
        // Caustics sample world*compression+offset, so their visible pattern
        // travels in the inverse direction. Grains follow that same swell,
        // with weaker movement low in the water column and tiny local eddies.
        positionMeters=(positionMeters-sedimentSwell.xy*(.55+.45*vDepth))/sedimentSwell.z;
        positionMeters+=vec2(sin(time*.23+seed*37.0),cos(time*.17+seed*53.0))*(.06+current*.035);
        p.xz=(fract(positionMeters/worldSize+.5)-.5)*worldSize;
        float age=fract(time*(.025+seed*.017)+seed*5.0);
        vLife=smoothstep(0.0,.14,age)*(1.0-smoothstep(.86,1.0,age));
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.0);
        // Most grains occupy one or two CSS pixels; only a few near flakes
        // are larger. They are suspended matter, never lens-sized droplets.
        gl_PointSize=(1.0+seed*seed*seed*2.1)*(.72+vDepth*.48)*pixelRatio;
      }
    `,
    fragmentShader: `${common}
      varying float vSeed, vLife, vDepth;
      void main() {
        vec2 q=(gl_PointCoord-.5)*2.0;
        float angle=vSeed*6.283185+time*.035;
        q=mat2(cos(angle),-sin(angle),sin(angle),cos(angle))*q;
        q.x*=.85+fract(vSeed*17.1)*.75;
        q.y*=1.0+fract(vSeed*31.7)*.55;
        // Filled, asymmetric flakes: clipped angular edges and a soft centre,
        // without the hollow circular rim or elongated lens streak of a drop.
        float edge=max(abs(q.x+q.y*.18),abs(q.y-q.x*.11));
        float flake=(1.0-smoothstep(.35,.94,edge));
        flake*=1.0-smoothstep(.38,.80,q.x*.6+q.y*.8);
        float body=.72+.28*(1.0-smoothstep(.1,.8,length(q+vec2(.13,-.09))));
        float opacity=flake*body*vLife*sedimentStrength*(.32+.68*vDepth)*(1.0+lightning*.25);
        gl_FragColor=vec4(sedimentColor*(.68+fract(vSeed*11.3)*.52),opacity);
        #include <colorspace_fragment>
      }
    `,
  });
  const sediment = new T.Points(sedimentGeometry,sedimentMaterial);
  sediment.name='SuspendedSediment';sediment.frustumCulled=false;sediment.visible=false;sediment.renderOrder=22;
  scene.add(sediment);

  let shown=true;
  return {
    set visible(value){shown=!!value;shafts.visible=shown;dust.visible=shown;sediment.visible=shown&&uniforms.sedimentStrength.value>0;},
    get visible(){return shown;},
    get activeSediment() { return sediment.visible ? sedimentGeometry.drawRange.count : 0; },
    resize(worldWidth, worldDepth) {
      if (disposed || !(worldWidth > 0) || !(worldDepth > 0)) return;
      uniforms.worldSize.value.set(worldWidth, worldDepth);
      shafts.scale.set(worldWidth, worldDepth, 1);
    },
    update({ theme = {}, clock = 0, moving = false, arena = 'reef' } = {}) {
      if (disposed) return;
      if ((!initialized || moving) && Number.isFinite(clock)) uniforms.time.value = clock;
      initialized = true;
      const id = theme.id ?? 'clear-water';
      const murky = id === 'murky-water' || id === 'algae-bloom';
      const deep = arena === 'deep' || id === 'midnight';
      const storm = !!theme.storm;
      const undertow = id === 'undertow';
      const swell = waterSwell(theme,uniforms.time.value);
      uniforms.sedimentSwell.value.set(swell.x,swell.z,swell.compression);
      const pulse = stormLightning(uniforms.time.value,moving,storm);
      uniforms.lightning.value = pulse;
      uniforms.diffusion.value = murky ? .85 : storm ? .65 : deep ? .3 : .03;
      uniforms.strength.value = deep ? .035 : storm ? .018 + pulse * .35
        : murky ? .11 : id === 'bleak-overcast' ? .075 : id === 'red-tide' ? .085
          : id === 'abundant-sunlight' ? .29 : id === 'nutrient-rich' ? .25 : .21;
      if (arena === 'open-ocean') uniforms.strength.value *= .18;
      uniforms.lightColor.value.set(deep ? '#579cff' : id === 'red-tide' ? '#ffae79'
        : murky ? '#b6d8a3' : storm ? '#a8c4e0' : theme.light ?? '#daf9ed');
      uniforms.dustStrength.value = deep ? .11 : storm ? .08 + pulse * .04 : undertow ? .12 : murky ? .22 : .31;
      if (arena === 'open-ocean') uniforms.dustStrength.value *= .35;
      uniforms.current.value = Math.min(3.4, Math.max(0, Number(theme.current) || 0));
      dustGeometry.setDrawRange(0, deep ? 24 : storm || undertow ? 36 : count);
      uniforms.sedimentStrength.value = storm ? .23 : undertow ? .16 : 0;
      uniforms.sedimentColor.value.set(storm ? '#819ba8' : '#9aaea9');
      sediment.visible = shown && uniforms.sedimentStrength.value > 0;
      sedimentGeometry.setDrawRange(0,storm?sedimentCount:240);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      scene.remove(shafts, dust, sediment);
      shaftGeometry.dispose();
      shaftMaterial.dispose();
      dustGeometry.dispose();
      dustMaterial.dispose();
      sedimentGeometry.dispose();
      sedimentMaterial.dispose();
    },
  };
}
