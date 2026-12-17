# Living reef

The canonical app checkout is `C:/Users/jacob/.codex/worktrees/moorea-beta-3/SeaPals`,
branch `codex/moorea-wildlife`, based on `0b62e90` (TestFlight build 4).
The scene adds a shared top-down presentation to that app and `/simulator-v2`.
It preserves the account runtime, multiplayer engine, and original simulator.
No deployment or new TestFlight binary is part of this change.

## Rendering and cost

Unreal renders environment assets during authoring. Those assets are bundled in
the native app and served as ordinary local-origin media on the website. Three.js
renders played creatures, growing coral, schools, particles, shadows and water
light on the player's device. There is no Pixel Streaming endpoint, signaling
server, TURN service, per-match GPU allocation, or automatic remote-render fallback.
Static hosting, downloads and the existing multiplayer services still have costs.
No cloud spending limits or provider billing guarantees are configured by this code.

Moving caustics use the actual Unreal `T_Caustics_BC` texture and the three
panners from `M_Caustics`, projected into the shared world over both the background
and local 3D animals/corals. Light shafts and illuminated particles are local
layers that change with water clarity, sunlight and storms. Their two draw calls
approximate volumetric scattering; they are not Unreal's volumetric renderer.

This is not a packaged Unreal runtime or a claim of complete visual parity.
The Reef background is an actual Unreal capture; its terrain and original lighting
are baked. Animated refraction and caustics make that imagery move, but the local
overlays cannot selectively bend every baked colony. A captured height field
supports terrain-following shadows and height fog, but this is not full volumetric
relighting or occlusion of live creatures by every baked coral branch.
The deep uses a night-lit bank from the same source map; Open ocean uses its water
surface. Neither is a newly authored biome. Missing species use representative geometry. Those parts still need
art direction and native iPhone performance validation to meet the requested finish.

## Actual Unreal source

- Project: `C:/UnrealProjects/Ocean/Ocean.uproject`, UE 5.8.
- Map: `/Game/CinematicReef/Maps/Moorea_ForeReef`.
- All 7,691 source PCG instances remain in the capture; this is not the earlier
  195-instance simplified GLB prototype.
- Reusable captures hide creature actors in memory so Red Tide can remove all life.
- Portrait and landscape cameras, source hashes and provenance are recorded in
  `public/models/reef/moorea-bake.json` and the asset manifest.
- Original levels, materials, sequences and presets are not saved by the capture.

The capture logs and PNG masters are in the authoring checkout's
`artifacts/unreal-quality-reference/`. `scripts/reef/encode-unreal-bakes.mjs`
encodes the captured frames as WebP; it does not invent replacement scenery.
The simplified environment GLB stays in authoring artifacts and is not needed by
the canonical app's baked delivery.

## Game state and controls

`livingReefState.mjs` projects only public, played cards into stable entity IDs.
It never consumes the gameplay random stream or receives private hands, deck
order, account data, or game action callbacks. Stage changes grow an existing
coral. Removal removes its creature. Hosted instances preserve their identities.
Conditions control water tint, light, visibility, currents and ambient life.
Nutrient Rich and Midnight have visual profiles without changing the rules deck.

One continuous scene sits beneath both players' boards. The eye control hides
cards with `visibility`, `inert` and `aria-hidden`, preserving board geometry.
Show cards, Escape and Back remain reachable. Mandatory choices and errors restore
cards, and online match status and clocks remain visible. Arena selection is an
account-scoped visual preference and does not submit a move.

The existing water and card UI remain until the real environment is ready. Missing
assets or WebGL context loss restore them. Rendering pauses when hidden/offscreen,
limits device pixel ratio and frame rate, and respects reduced-motion settings.

## Local models

The initial exact card mappings are Blue Whale, Reef Shark, Brain Coral and
Staghorn Coral, with Yellow Tang for ambient schools. The blacktip now uses the
editable homepage Tripo mesh and its 16-bone rig from `tmp/moorea-swim/Blacktip-Moorea.blend`,
with the motion equations from `stage.py`. The old Unreal Resculpt_v2 cruise loop
is preserved only in authoring backups. The blue whale retains its Tripo geometry
and textures, with a locally authored 16-bone rig replacing the eight morph poses.
Both have portable fallback clips, but the arena evaluates speed- and steering-driven
bone poses directly. No whole-animal world trajectory is baked into either GLB.
See `public/models/reef/provenance.json` for hashes and sources. Other card species
still use representative geometry; these are not finished species assets.

Models are self-contained GLB with embedded textures and no remote decoders.
Build validation rejects external resources, unsupported compression, corrupt
GLBs, and missing manifest dependencies. Native bundles contain the local media;
hosted `/app/` uses `/models/reef/` at the website root. Signed Tripo URLs and
credentials do not belong in the app or repository.

## Verification

The local scene preview also offers an experimental **Seafloor · looking up**
view. Its perspective camera sits near the bottom and looks toward a procedural
moving surface. Small fish keep their physical size, with roaming bounds fitted
to the near-water camera footprint; the higher sharks and whale retain their
routes. Distance fog uses actual camera-to-animal distance in this view.
The surface uses one analytic background draw, without textures, streaming,
offscreen render targets or dynamic shadows. It is a newly authored surface
effect, not an upward-looking capture from the Unreal level.

The shared renderer and `LivingReefScene` accept `cameraView: "surface"`; the
default remains `"top-down"`. The comparison selector is in the local preview,
so this experiment does not change existing matches or add another arena.
Switching the camera uses the existing fade, then restarts animal entrances.
The top-down view retains the captured reef and is available for comparison.

Run the canonical checkout's mobile unit tests, simulator tests, native-bundle
build, hosted `/app/` build, and the living-reef browser checks. Those checks cover
public state projection, local assets and shader loading, condition changes,
Red Tide visibility, cleanup, account-scoped hide/show, and mandatory online
decisions through the existing server harness.

Windows Chromium checks do not establish iPhone thermal behavior, memory pressure,
WebKit rendering or final visual parity. Validate those on an actual iPhone before
preparing a new TestFlight release.

## iPhone 15 performance and source calibration

The minimum quality target is **iPhone 15**, with a 60 FPS rendering target. Render
timing follows the display (capped at 60 on ProMotion). Hidden/offscreen views
stop rendering. Dynamic shadows are disabled for every creature and played
coral, including the large whales. There is no dynamic shadow receiver or
shadow render pass. The original captured environment lighting remains.

The background and live models share an analytical exponential height-fog pass.
The background samples the captured terrain height; geometry uses its animated
world height. This adds depth-dependent blue absorption/scattering without a
volumetric ray march or another full-screen render target. Open ocean retains the
source cobalt water, has no seafloor caustics or floor shadows, and uses restrained
moving shafts. The sun, caustic projection and shaft direction use the source
Unreal light basis, consistent with the captured coral lighting.

One world unit is one metre in both orientations, including cover cropping.
Regular source branching colonies have a median intrinsic span of 0.597 m and
height of 0.503 m; massive colonies are 0.511 m across and 0.370 m tall. These are
growth-form equivalents for the Tripo staghorn/brain models, not identical source
species. Stages use 90%, 100% and 110% of those dimensions. Source measurement
details and exclusions are recorded in `moorea-calibration.json`.

Sharks below 220 projected CSS pixels use the 5,998-triangle LOD;
larger views retain the 17,999-triangle homepage asset. The near-camera whale keeps
its 18,000-triangle hero model. The additional 8,000-triangle whale LOD is prepared
for future distant roles. LOD animations and silhouettes were compared with the
originals; each LOD's estimated texture memory is about 4 MiB instead of 16 MiB.
Instanced ambient fish share their geometry/materials. Models are loaded lazily.
Brain/staghorn corals below 48 projected pixels use 1,500/2,000-triangle LODs
instead of 5,000 triangles each; the same physical measurements apply to both.

The authoring benchmark uses one whale, ten sharks, 24 corals and 150 ambient fish.
Its raw results distinguish browser callbacks, rendered frames, shadow frames,
CPU submission and sampled GPU time. Desktop Chrome at a phone viewport is not
an iPhone benchmark. Before release, profile the native WKWebView on a physical
iPhone 15 for at least 15 minutes in this workload, including orientation changes,
conditions, hide/show and app background/resume. Record median/p95 frame times,
memory, thermal degradation and power; target 16.7 ms frames without recurrent
33 ms spikes. Do not claim that target is met until the device run is recorded.

## Natural motion and condition effects

Played creatures follow curved routes with heading and pitch aligned to actual
three-dimensional velocity. Sharks cruise at varied seeded depths. A subset
performs a planned ascent during a crossing, pitching into a short upward swim,
then easing level and holding its new depth. These ascents are independent of
other animals: sharks no longer brake, jerk into a neighboring lane, or constrain
their pitch in response to collisions. Transits reset only outside the view.
Large-animal intersections can occur; this is intentional presentation motion,
not a collision-free simulation. Schooling fish retain their local avoidance.
Independent animation clocks remain continuous as effort changes. The blacktip's
spine wave builds toward the tail, subtracts inherited parent bend, follows prior
route headings through turns, and drives the head counterpose, upper tail lobe,
pectoral and pelvic fins. Anticipatory stroke rate uses near-future route speed.
The parent supplies actual heading and climb; the rig alone supplies banking and
subtle stroke motion. This is the homepage shark's movement system adapted to
live routes, not the pre-rendered homepage film. It is not a tiger-shark asset.
Murky-water visitors use the same rig with fog and subdued materials.

The geometric water surface is 44 metres above the scene datum. Whale routes sit
near 37–39 metres, limited by their full-body envelope below that surface. The
close pass is 12% larger than before; moving closer alone would not increase
apparent size with the capture-aligned orthographic camera. Sharks begin in the
9–22 metre band, with selected transits climbing to a higher level. These are
presentation coordinates, not physical measurements of the original capture.
The upper animal layer uses a smooth, bounded optical-height mapping so animals
stay visibly underwater while the captured reef floor retains its original fog
calibration. Creature and coral materials have separate shader cache keys.
The school planner reads at most 64 large-animal snapshots; large animals do not
react to those snapshots.

The whale uses a dorsoventral traveling wave, a restrained shoulder/head response,
fluke pitch about its caudal root, trailing outer flukes, and paired pectoral
steering. Its source geometry, UVs and textures are unchanged. The turn bank lowers
the inside side, and neither controller adds artificial vertical translation.

Ambient fish use deterministic local steering, separation and alignment in small
groups. A spatial grid bounds neighbor work; visible whales and sharks create
avoidance regions. Each fish has its own continuously integrated GPU stroke phase and effort,
with deformed normals, steering curvature and group depth trajectories. Tang use
pectoral-led motion with restrained axial bending, baitfish use rear-body and
caudal propulsion, and krill use paired swimmerets on a mostly stable trunk.
Sardine Run uses the user's Tripo herring (`8f4adccc-847e-4c42-857a-89725c76388a`),
reduced from 246,306 to 800 triangles with the original appearance projected onto
a clean 256-pixel PBR atlas. All 360 fish share one opaque instanced draw and use
vertex-deformed bodies, caudal fins and normals, with no skeletons or animation
mixers. The 237,472-byte GLB is self-contained and loaded on demand. Its original
export is preserved in `artifacts/reef-scene/herring-school/source/`.
The baitfish and krill have separate geometry with explicit fin masks. Gait changes
reuse the material shader and do not add draw calls. Krill Bloom uses 420
individuals (three times the previous 140); Sardine Run uses 360 (previously 180).
The motion system is presentation-only and never consumes gameplay RNG.

Jelly Field uses custom translucent moon-jelly geometry: pulsing domed bells,
radial canals, four horseshoe structures, oral ribbons and trailing tentacles.
Fishing Nets uses two separate billowing diamond meshes, sagging ropes, weathered
floats and weights. They enter at staggered times and descend onto sampled reef
heights. Jellyfish enter from different edges and depths. These are authored
procedural condition visuals, not Tripo downloads or
exact models for every jellyfish card. They use three and four draws respectively,
single-pass transparency and no transmission buffer or shadow pass.

Broad light shafts and pools drift and fade independently. The background and
models share metre-scale caustic displacement for Undertow and Hurricane. Storm
lighting uses isolated sharp attacks and fast decay, separate from slow weather
interpolation. Fine irregular sediment replaces the large bubbles/streaks and
follows the same swell displacement as the caustics. Bleaching applies a pale,
depth-tinted substrate treatment after atmospheric compositing so the captured
ocean floor visibly loses color while retaining its relief. Reduced motion and
pause freeze motion and suppress lightning entirely. Red Tide suppresses life.

Arena and condition changes fade through dark water. The opaque midpoint waits
for the selected arena texture and height field, then reveals the new scene;
rapid selections coalesce. This needs no second rendered scene or frame copy.
Reduced motion skips animated fades and entrances. Arena changes restart animal
entrances; new coral descends from above to its calibrated reef anchor.

Source credits include the user's original reef, CC0 Smithsonian coral scans and
CC0 Poly Haven Rock Surface textures; full credits are in the Unreal project's
`SourceArt/CinematicReef/THIRD_PARTY_CREDITS.md`. The scene is an artistic reef,
not a surveyed or scientifically validated reconstruction.


## Homepage animation reference review (2026-12-16)

The four-page `output/pdf/SeaRealm-How-the-Fish-Swim.pdf`, its editable source
rig/program, and the canonical 30-second homepage film were inspected together.
The delivered shark's sampled straight-cruise tail sweep is 27.1 cm against 2.78 cm
at the nose for a 1.4 m model. That preserves a quiet head and growing posterior
wave; it is not a claim that every live route equals the homepage choreography.
Both shark LODs preserve the same joints and motion. Whale checks cover skin
weights, unchanged basis geometry/textures, continuous clip values/derivatives,
and head-to-fluke movement progression.

`artifacts/reef-animation/` contains delivery hashes, playback recordings at normal
and quarter speed, 60 passing reef tests, 44 passing mobile checks, and successful
native/hosted/Next builds. The canonical native and hosted renderer chunks match.
Desktop RTX 3080 Ti checks with ten sharks, a whale, 24 corals and either 150 fish
or 420 krill retain 16.7 ms median / 16.8 ms p95 render cadence and 39 median draw
calls; no dynamic shadows or offscreen render passes are enabled. Desktop
CPU callback p95 is 3.5 ms for 150 fish and 3.6 ms for 420 krill. The phone-sized
Chrome check is a viewport/DPR check, not a physical iPhone measurement.

## Water-column and herring revision (2026-12-16)

The canonical native, hosted and Next builds pass with 67 reef tests and 44
mobile tests. The motion suite checks 120 seconds per scenario, including ten
6.6-metre sharks with 28/50-metre whales, using full pitched-body envelopes.
Browser playback verifies the real herring, exactly one active school draw,
condition changes, clean creature removal, screenshot-exact pause/reduced
motion, and desktop/phone viewport layouts. The checks are recorded under
`artifacts/reef-water-column/`.

The final desktop stress test includes one whale, ten sharks, 24 corals and
360 authored herring: 16.7 ms median / 16.8 ms p95
render cadence, 3.4 ms CPU callback p95, and
37 median draws. The phone-viewport Chrome run records
16.7 / 16.8 ms median/p95 cadence. Both run
on the desktop GPU; physical iPhone 15 thermal/power testing remains pending.

## Reef-platform camera experiment (2026-12-16)

The optional `cameraView: "platform"` places the camera at the user's measured
Unreal viewport, looking upward across the limestone shelf. Both the shared
iPhone match screen and simulator-v2 offer **Top-down / Reef platform** with a
saved account preference. Top-down remains the default. Open ocean and deep
use top-down and retain the preferred Reef view for when the player returns.

Three clean Unreal renders retain the original lighting, fog, rock materials,
and composition. A matching packed 16-bit forward-depth image supplies rock
occlusion in one background draw. Source terrain is sampled offline for coral
anchors; the 119 MB source mesh is not shipped. Image and depth share exactly the
same camera and cover crop. Captured lighting is a still render with subtle
client animation, not a live Unreal stream. Source maps and assets are not saved.

The platform effects revision removes the baked sun disk and direct radial
shafts in an isolated Unreal capture. Client surface waves now distort the sun
and shaft fan about one calibrated source direction. The original rock relief
receives shared world-space caustics and moving surface shade; no creature casts
a dynamic shadow. Surface movement strengthens in undertow and hurricane.
Midnight has no sun disk, shafts or direct sunlight. Hard coral skeletons stay
rigid; soft fans have a small capped sway. Bleaching/disease recolour the played
corals white/brown. A source primitive-stencil mask applies the same treatment
to captured living coral while excluding limestone, sand and dead rubble.
The three shipped masks total about 110 KB. Two thin diamond-weave
nets descend under world gravity toward the camera, rather than using the
top-down net footprint. Their resting shape is sampled from a small height grid
of the original ledge geometry. Paused and reduced-motion views remain still.

The source water reflection and static terrain shadows remain captured imagery;
these effects do not turn the scene into a live Unreal simulation. The rendering
still uses one depth-writing platform draw, without a postprocess render target.

Verification for this effects revision: 111 focused checks, phone/tablet UI
flows, native and hosted mobile builds, and the Next.js website build pass.
The native and hosted scene chunks are byte-identical. The desktop Chrome
stress scene (one whale, ten sharks, four foreground corals and 360 herring)
holds 16.7 ms median / 16.8 ms p95 render cadence at desktop and iPhone15
viewport sizes, with no measured long tasks or offscreen rendering passes.
Those timings use an RTX3080Ti; physical iPhone15 testing remains outstanding.
Playback verifies changing ledge light, exactly unchanged bare-rock pixels in
bleaching/disease, midnight, two falling nets and exact motion freezing.
Evidence is in `artifacts/reef-platform-effects/` and
`artifacts/reef-view-switch/browser-validation.json`. This revision is local;
it has not been deployed or sent to TestFlight.

Played corals keep their calibrated physical dimensions. Small fish occupy the
near water, sharks the middle distance, and a 30-metre whale passes farther out.
This camera experiment has four validated foreground planting sites; it needs
an expanded placement layout before it can replace the view for a full match.
These routes use the existing full-body swimming poses and planned ascents;
there is no reactive large-animal collision solver. Route speed is independent
of viewport width. Dynamic cast shadows remain disabled.

Capture, registration and playback evidence lives in
`artifacts/reef-platform-view/`. Native iPhone performance still requires a
physical iPhone15 or newer; desktop phone-sized checks cannot establish it.

## Planned ascents and closer whale (2026-12-16)

This revision replaces the prior large-animal collision solver. Selected sharks
make an eased 4.8–6.8 second ascent, pitch into their actual three-dimensional
velocity, and hold the higher level until the next offscreen transit. Other
animals cannot trigger abrupt braking or depth corrections. Pause and reduced
motion freeze the route and rig. The whale cruises level closer to the camera
and occupies 12% more screen width.

All 68 reef checks and the native, hosted and website builds pass. Browser
playback checks the complete climb and level-out, crowd behavior, phone viewport,
and exact pause/reduced-motion freeze. Artifacts are in
`artifacts/reef-planned-ascents/`. This is a local build; physical iPhone
verification and publication remain outstanding.
