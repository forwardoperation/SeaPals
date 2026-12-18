# Oceanic and Deep creatures in Living Reef

Simulator V2 and the mobile app use the same card assignments in
`public/models/reef/manifest.json`. Play **Open Ocean** or **Darkness Shroud**
to see some of the new creatures. Use the camera menu to hide the cards and
watch the arena. Pick the overhead view in Deep to see bottom dwellers.

## What appears in a match

- The 75 animated models cover 85 set-list entries. The current catalog has
  82 playable entries. Yeti crab, hatchetfish and bloody-belly comb jelly
  appear as residents when the Abyss habitat is active in Deep. They take
  no board slots and have no effect on play.
- Sardines, anchovies, silversides, herring and krill share a separate
  animated mesh per species. A base card, stage 1 and stage 2 request 60,
  105 and 150 members respectively. The largest active request for a
  species wins. The scene shares a limit of 420 members across schools.
- The rig supplies body motion while the arena supplies position, orientation,
  entrances and attacks. Tripod fish, giant isopod, brittlestar, giant tube
  worm and yeti crab stay on the seabed in views with a visible floor.
  Display sizes are approximate and small species are enlarged for legibility.

## Asset preparation

The original rigged gallery and source hashes live under
`output/tripo/searealm-oceanic-deep` in the authoring workspace. Run
`node scripts/reef/prepare-searealm.mjs` there to regenerate the game files,
manifest assignments and provenance together. Release builds only need the
prepared files in `public/models/reef`. No Tripo credentials or network
generation calls are needed to build or play.

There are 75 main files and 62 lower-detail variants. Main individual models
retain the 1K textures. Small school meshes use 256px textures. School members
blend adjacent samples from the same rig on the GPU with independent phases.
Only models used in the current session are loaded into the renderer.

## Verification

Run `node --test src/app/simulator/livingReefSeaRealm.test.mjs` from the project
root to check assignments, asset hashes, animation loops, school density,
restored positions and habitat residents. From `apps/mobile`, run
`npm run build`, then `npm run preview -- --port 4173`. With that local server
running, use `npx playwright test reef-searealm.spec.mjs --project=phone --project=webkit-phone`
to exercise all playable entries and the three residents in the built renderer.
