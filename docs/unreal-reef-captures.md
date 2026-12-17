# Unreal reef capture workflow

`scripts/reef/render-original-reference.py` runs in a separate Unreal 5.8 editor
against `C:/UnrealProjects/Ocean/Ocean.uproject`. It loads the saved
`/Game/CinematicReef/Maps/Moorea_ForeReef`, creates temporary orthographic cameras,
and runs the existing native deferred Movie Render Queue preset. It never calls
an asset, map, sequence, or preset save function. Unreal still writes its normal
logs and derived-data caches.

The native source has 7,691 saved PCG reef instances. Captures retain those
instances and the original terrain geometry and coral materials. The optional
coral-floor recipe described below changes only copied floor materials. Each environment-only
job hides its fish, sharks and associated sequence-player actors in the PIE
render world. The full list is recorded with the image metadata. No wildlife
should be permanently baked into an image that must support Red Tide.

## Reproduce the selected reef background

From PowerShell, set these process-local environment variables before launching
the editor. Keep the process hidden when running unattended.

```powershell
$env:SEAREALM_REEF_RENDER_MODE = 'realtime'
$env:SEAREALM_REEF_HERO = '1'
$env:SEAREALM_REEF_CLEAN = '1'
$env:SEAREALM_REEF_ARENA = 'reef'
```

Run `UnrealEditor-Cmd.exe` with the Ocean project followed by:

```text
-ExecutePythonScript="<checkout>/scripts/reef/render-original-reference.py"
-EnablePlugins=PythonScriptPlugin,EditorScriptingUtilities
-unattended -nosplash -RenderOffscreen -NoSound
-abslog="<checkout>/artifacts/unreal-quality-reference/render-clean-f8.log"
```

`<checkout>` is the authoring checkout containing the script, not an Unreal path.
The script computes all output paths relative to its own repository. There is no
cloud renderer or per-player rendering service.

The selected clean reef masters are written to
`artifacts/unreal-quality-clean-f8/{portrait,landscape}-environment-realtime/00024.png`.
`render-status.json` records exact camera position, rotation, projection extents,
resolution, hidden actors and render-only adjustments.

The clean capture disables only the actual bound caustic light function
`/Game/Materials/M_Caustics` and increases the sun's angular size from 5 to 8
degrees in memory. The sun stays at its saved 65,000 lux. Animated caustics and
condition grading are supplied by the client. The original material instance
`MI_Moorea_SurfaceTransmission` is not the saved light's current binding.

The camera explicitly transfers the source CineCamera's f/8 aperture. Copying
its stored postprocess structure alone omits the aperture that CineCamera
normally supplies at runtime. Earlier captures without this transfer are
overexposed and should not be used as quality references.

## Other captures

Set `SEAREALM_REEF_CLEAN=0` with `HERO=1` and `ARENA=reef` to produce matching
source-caustic references under `artifacts/unreal-quality-hero-f8/`.

Set `CLEAN=1`, `HERO=1`, `ARENA=deep` to capture the original eastern bank under
blue night lighting. Outputs are under `artifacts/unreal-quality-deep/`. This is
a night-lit part of the saved reef, not a separately authored abyss ecosystem.
Its wider camera stays inside the source terrain boundary.

The experimental `ARENA=ocean` hides reef and bottom meshes, preserves the real
ocean surface, and captures above it. The current strict orthographic result is
nearly uniform blue despite a lighting/normal-strength test. It is a technical
reference, not a finished ocean arena background.

Path-traced attempts on this local RTX 3080 Ti hit D3D12 ray-tracing timeouts,
including a smaller-dispatch retry. Native deferred captures completed. Do not
describe these outputs as path traced or use the failed run's stale status as
evidence of a completed render.

## Owned coral floor materials

The user-owned [Coral Material Pack 1 by Fateloom](https://www.fab.com/listings/7c960e15-100c-4129-9560-410a24d1f606)
is installed in Ocean at `/Game/sAh_CoralMaterialPack_1`. Its seven variants
each provide 4K base-color, normal, displacement and packed occlusion/roughness/
metallic maps. The licensed source textures stay in the Unreal project; the
app receives rendered environment images.

The source floor is a pair of static meshes, not a Landscape actor. The opaque
limestone substrate covers most of the sand mesh, with exposed sand visible in
the channels. Coral surface blending must therefore affect the limestone and
its relief banks as well as the exposed sand. Applying it only to
`MI_Carbonate_Sand` misses most of the visible floor.

`SEAREALM_REEF_CORAL_BLEND` selects a JSON configuration for
`scripts/reef/coral_floor_blend.py`. The capture process duplicates the source
material graphs and instances into unsaved review packages, adds deterministic
world-space patches, and substitutes only the terrain component material slots
in memory. It does not displace geometry or alter the authored coral colonies.
The selected recipe uses variants 5 (pale maze ridges), 6 (fine mottled
encrusting colonies), and 4 (rounded polyps), with varied texture rotations and
scales. A fixed seed makes the irregular patch pattern stable across captures.
`SEAREALM_REEF_OUTPUT` selects a separate output directory for comparisons.
The render report and encoded bake metadata retain material provenance.

Run `scripts/reef/render-coral-floor.ps1 -Arena reef`, then the same command with
`-Arena deep`. The launcher runs a separate hidden editor and refuses to reuse
an existing review output; use `-ReviewName coral-floor-v2` for a later revision.

Material-only recaptures reuse the existing height fields. The image encoder
checks both camera projections before writing either orientation and preserves
height-field and calibration metadata. A changed camera or terrain geometry
requires new height captures. Extra source material samples are paid for during
the offline Unreal render; the runtime still samples one environment image.

The delivered reef and deep captures use this recipe in both orientations.
Masters are in `artifacts/unreal-quality-coral-floor-{reef,deep}/`; encoded
images add 358,596 bytes in total over the previous four backgrounds. Their
projection, dimensions, height fields, and runtime renderer are unchanged.
Validation and nine scene screenshots are recorded in
`artifacts/reef-materials/` and `artifacts/reef-preview/coral-floor-final/`.

## Projection and delivery

For these cameras, Unreal pitch -90 and yaw -90 produces screen-right +X and
screen-up -Y; the script records the actual vectors. Do not infer the opposite
vertical orientation. Portrait reef covers 2,800 by 4,977.78 cm, and landscape
reef covers 5,000 by 2,812.5 cm, centered at (20,700, -49,000, -300) cm.

Keep PNG masters in authoring artifacts. Encode the selected pair with
`scripts/reef/encode-unreal-bakes.mjs`, preserving source hashes and camera
metadata. The website serves the encoded local assets; the iPhone package must
include them offline. A baked frame preserves appearance from this projection,
but it cannot provide dynamic terrain relighting, per-colony bending, or true
occlusion for newly played 3D creatures by itself.

## Original animated lighting assets

`scripts/reef/export-unreal-lighting.py` exports the texture referenced by the
actual bound `M_Caustics` graph and records its nodes, source fog controls and
available light-shaft material in `artifacts/reef-lighting/source-lighting.json`.
Run it with the Python commandlet and `-NullRHI`; it does not require a GPU render.
The saved graph references `T_Caustics_BC`, a 4096-square sRGB repeat texture.
`scripts/reef/encode-unreal-lighting.mjs` produces its inspected 1024-square
lossless WebP delivery asset and `public/models/reef/moorea-lighting.json`.

The original caustic output is three linear-light texture samples multiplied
together, then multiplied by `cas=20`. Their UV speeds per second are
`(0.012,0.0134)`, `(0.048,0)`, and `(0,-0.04)`. The directional-light function
projects onto its local Z/Y plane at a 1024-cm scale; metadata records the basis.
Although its panners reference UV channel 2, Unreal supplies the same projected
light coordinate to every channel for this material domain.

The saved light's screen-space shaft bloom and occlusion flags are disabled.
Native volumetric fog is enabled, with scattering distribution 0.65, albedo
`(0,130,235)` in sRGB8, density 1, extinction scale 1, and 150-m fog distance.
The project's separate `M_PP_UnderwaterLightShafts` includes a procedural
64-step scattering approximation; its source code and instance parameters are
preserved in the metadata, but it is not bound in the audited saved postprocess
volumes. A client implementation can reuse that source algorithm while remaining
explicitly separate from Unreal's native volumetric rendering.

## Physical scale, sunlight and surface height

Run `scripts/reef/calibrate-unreal.py` using the Python commandlet with
`-NullRHI`, then `node scripts/reef/build-unreal-calibration.mjs`. The latter
also reads the original, unreduced sand mesh in
`artifacts/living-reef/moorea-source.glb` to establish the median floor at
Unreal Z = -1680.32093048 cm. Public results are in
`public/models/reef/moorea-calibration.json`; detailed per-instance evidence
stays in `artifacts/reef-calibration/source-calibration.json`.

Client metres map to `(UE X - center X, UE Z - floor Z, UE Y - center Y) / 100`.
At the saved capture altitude, the camera is 13.8032 m above that floor.
The surface-to-sun vector in those client axes is
`(0.52728211, 0.74314483, 0.41195794)`, so shadows travel toward screen upper
left. A directional light should be positioned along this vector from its
target. The original regular branching colonies have median intrinsic diameter
0.5966 m and median world height 0.5029 m; massive colonies have diameter
0.5108 m and height 0.3696 m. Use these growth-form references with stage scale
0.9, 1.0 and 1.1. Source Pocillopora and Porites are growth-form comparisons,
not exact species matches for the Tripo staghorn and brain coral models.

Run `scripts/reef/capture-unreal-height.py` through the offscreen editor using
the same launch options as the image capture, then
`node scripts/reef/encode-unreal-height.mjs`. This captures the original full
geometry with a scene-depth camera, using the exact cameras in `moorea-bake.json`
and `deep-bake.json`. Water and wildlife are hidden only in memory. Four height
maps are delivered at 576 by 1024 or 1024 by 576 pixels, with complete coverage
and approximately 1.7–1.9 cm height quantization. These encode the first opaque
surface, including static coral, rather than only the sand beneath it.

Each frame's `heightField` supplies a URL and `minHeightMeters` /
`maxHeightMeters`, relative to the median floor. Decode its red channel as
`minHeightMeters + red * (maxHeightMeters - minHeightMeters)`. This is linear
data: use `NoColorSpace`, clamp wrapping, linear filtering, and the same
vertical texture orientation as the matching background. No sRGB transfer is
applied. Source images, cameras and float depth buffers are hashed in the
metadata. Rerunning the calibration builder must be followed by the height
encoder to restore the frame height-field entries.

The saved volumetric fog has a 20 m near fade-in distance. This is a gradual
per-slice ramp, not a hard 20 m cutoff; the roughly 13.8 m camera-to-floor path
receives substantially less accumulated fog. A client analytical fog model
can use physical ray length and the surface-height field to make the haze
vary with depth. It remains an approximation of native Unreal volumetrics.
