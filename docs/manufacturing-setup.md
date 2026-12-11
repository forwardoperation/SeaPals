# Manufacturing integration and activation

The implementation connects paid-order intake, immutable booster draws, private
Figma PNG releases, separate Epson/Canon print jobs, a QR work ticket, a staff
checklist, and buyer milestone emails. **Printing is enabled for Reef, Deep,
and Oceanic booster jobs and Drop Off decks approved with Send to printers.** Buyer manufacturing
notifications and paid test-order intake remain disabled.

Stock builds print only card fronts and backs. Their work tickets are not required,
including tickets in existing saved builds; the helper records an explicit skip
without claiming that paper printed. Customer orders keep their QR work tickets.
Packaged products still enter inventory only through barcode receiving after
quality checks. Accessory-only stock builds need no printed pages.

## Preview and reprint selected product pages

The local offline preview at `http://127.0.0.1:3128/admin/manufacturing` opens **New print order** automatically with sample products and printers. After **Exit preview**, tap **Open preview** to return. The live station requires a staff token.

Tap **Tutorial** in the station menu for an arrow-guided tour. **Next** moves the arrow to the next control and **Back** revisits the previous one. The tour uses your current screen where possible and labels examples **Sample data**. You can also open **Station tutorial** before signing in.

In **New print order**, tap a product picture to add a copy. Adjust the
quantities in **My print order**, then tap **Send to printers**. This creates
the stock job and records its print approval together. Follow **View job** to
track it, or start another order. **Print jobs** lets you search earlier work
by number and check progress.

For a replacement sheet, open **Partial prints**, choose its product and saved
run, then select the sheet sides to reprint. A draft full order stays in the
station while you visit partial prints or check a printer.

Open a job's **Reprint pages** tab to select specific sheets and sides from
the saved job. The item selector and sheet-range control work on large runs.
Open **Alerts** to review interrupted pages and blocked jobs. After checking
the paper and clearing the fault, use the action for the affected page or job.
**Finish & pack** contains the finishing checklist and stock receiving.

For station rollout, apply `supabase/manufacturing-station.sql` after the
receiving migration, then apply `supabase/manufacturing-stock-dispatch.sql`.
Deploy the station and agent API together, then update
and restart the Windows print helper. The migration adds the private printer
report and the workshop alert query. The **Printers** view shows when each
printer last reported. A reading more than three minutes old is labeled
**Last known**. A printer that exposes no numerical ink or toner level shows
its available supply warning or an unavailable level.

The helper samples its configured Windows queues once a minute. It requests
ink and toner levels from the IPP port URI or tries `/ipp/print` on port 631
at a standard TCP/IP port's printer address. For a vendor port or a different
endpoint, set `ippUri` on that printer's route in
`.private/manufacturing/printers.json`, using the printer's actual address
(for example, `ipp://printer.local:631/ipp/print`), and restart the helper.
Epson fronts and Canon backs can use different addresses. Shared Canon back
and ticket routes use the same supply reading. The helper reads Windows
low/empty warnings even when the device does not expose IPP supplies.

In Finished inventory, expand a product with multiple print pages. Choose its
saved print run, preview Epson fronts or Canon backs, and select the individual
sheets to replace. Repeated product copies in a build are listed separately.
The selector searches the latest 100 prepared workshop jobs.

Choose fronts, backs, or both, then tap **Send to printers**. The station
records “Replace damaged or missing pages” as the reason. Change this under
**More reprint options** when needed. All
selected sides queue in one atomic event with the saved artwork release, card
contents, and placement. The preview uses the same crop and positioning rules
as the printer renderer and loads private assets only after staff authentication.
Printing and reprinting never credit finished inventory.

A run must have finished its current printer submissions before replacement
pages can be queued. Resolve holds or interrupted attempts in the workshop.
Runs with received stock require a replacement stock build instead. If a request
loses its response, Retry same reprint checks the original request ID so it cannot
queue a second copy. No database migration is required for this page picker.

## Private artwork retention and recovery

Apply `supabase/manufacturing-artwork-retention.sql` **after all existing
manufacturing migrations**, including inventory, dispatch, and receiving. It
adds an archival registry and guards publication and job references during
reviewed storage cleanup. It does not delete artwork or alter print jobs. The
migration is safe to reapply. Reapply it after rerunning a baseline migration
that replaces `manufacturing_publish`, so the publication guard remains installed.

Run this read-only check from the local checkout with its server environment:

```powershell
node --env-file=.env.local scripts/manufacturing/storage-audit.mjs --project-ref ehlrzpcusxsbdsddyykm --output .private/manufacturing/storage-audit-YYYY-MM-DD.json
```

The output file must be new. The report covers the private manufacturing bucket
in that project, not organization-wide storage. It reports usage, active and
job-pinned releases, online and archived releases, and possible cleanup savings.
The default seven-day grace period applies to true orphan objects, measured from
the later of creation or modification. `--grace-days <days>` changes that period.
To review the additional savings from archiving a particular unpinned online
release, add `--archive-release <release-id>`; this only changes the report.
After that release has been archived, omit the option and use the saved registry.

Protect the **entire active release and every release pinned by any job**, including
completed, blocked, and unprepared jobs. Saved manifest references are checked as
well as the job's release column. Other online releases remain protected unless
explicitly selected for archival; shared hashes are retained while any protected
release needs them. Identical PNG bytes already share one content-addressed object.
The audit refuses incomplete pagination, missing references or online assets,
unexpected paths, changing snapshots, and archived releases still pinned by jobs.
It reports cleanup activity without exposing its token. Resolve those failures
before considering a cleanup; a report is not authorization to delete.

Before a separately approved cleanup, preserve the exact release manifest and
candidate PNGs in a verified recovery archive, checking SHA-256 and file sizes.
Ignored caches on the same PC are useful recovery copies but are not independent
backups. The service-only cleanup guard records `archived_at` and `archive_ref`,
rechecks job/release references, and blocks publication until cleanup finishes.
Actual object removal is a separate, reviewed Storage operation. If interrupted,
inspect the saved cleanup receipt and remaining objects before completing the
matching guarded operation; do not blindly clear the guard. This workflow installs
**no automatic deletion and no scheduled task**. The audit has no apply/delete mode.

To restore an archived release, follow its `archive_ref`, restore its exact missing
PNGs under their original private hash keys with the required upload metadata,
and verify every manifest-listed object's checksum and dimensions. Then clear
`archived_at` and `archive_ref` together through the service-only maintenance path.
The database rejects that change while cleanup is active or artwork is missing.
Restoring the registry does not activate the release: explicitly publish the exact
immutable manifest only if it should become the default for new work. Existing
saved jobs, booster draws, inventory, and reprint geometry stay unchanged.

The approved October 30, 2026 cleanup archived 346 obsolete PNGs locally before
removing their cloud copies, reducing this bucket from 1,585,399,544 to 941,078,335
bytes (437 PNGs). All eight saved jobs and their complete releases were retained.
`local:2026-10-30-storage-quota` resolves to
`.private/manufacturing/archives/2026-10-30-storage-quota/` in the main local
checkout; its plan, exact manifests, PNGs, and cleanup receipt support recovery.
This is a local recovery archive, not a separate off-device backup.

## December 10 XY adjustment: immutable V12 layout

V12 follows Figma snapshot `2431541584225835023` /
`2026-12-11T02:10:20Z` (December 10 local time). The Epson front grid now starts
at (63, 63), with the same 2330 x 3170 dimensions. All nine card positions move
8 pixels right and 14.83999633789062 pixels up from V11. Native card sizes and
Figma rounding are preserved. The tiled water moves independently to (61, 60).

The front grid remains empty. Sync checks its native geometry and independently
derived cell centers; it exports only full-page background instance `4317:8435`.
The complete Canon rear page `4311:139076` retains its grid at (158, 86), original
card placement, staple markers, top bar, and registration line. Both exports are
native 2550 x 3300 PNGs. Ordinary cards and separate holo batches share this pair.

Conditions' reviewed insets follow the same front translation without resizing.
The deck/set labels and first-sheet stock number remain in the clear middle
margin, outside the shifted water and card bounds. Flyers remain unmarked.
New jobs use V12 after activation. Previously prepared jobs retain their pinned
V1-V11 artwork and geometry. Deploy the V12-aware server and update the local
helper before activating the new release; no printer-driver settings change.

## November 13 final front adjustment: immutable V11 layout

V11 follows Figma snapshot `2421423306561987610` /
`2026-11-13T18:29:52Z`. It moves the Epson front grid and all nine saved card
positions exactly 10 pixels upward: grid (55, 77.83999633789062), size
2330 x 3170. The water moves from (53, 76) to (53, 66). Card sizes, horizontal
positions, original Figma rounding, staple marks, and margin labels remain intact.
Conditions' reviewed insets receive the same 10-pixel vertical translation.

The front grid is empty. Sync validates its native geometry and independently
derived cell centers against the saved V11 positions, rejecting added guides or
a different grid. The front export remains native 2550 x 3300 background instance
`4317:8435`, validated inside parent `4311:139557`.

The Canon template and its existing PNG are unchanged from V10. Only the front
PNG is replaced in the new release; the other 271 assets and their provenance
are retained. New jobs use V11 after activation. Saved V1-V10 jobs and reprints
keep their pinned geometry and artwork. The printer transport and stock/product
workflow are unchanged.

## November 13 templates: immutable V10 layout

V10 follows Page_Templates snapshot `2421344107286948694` /
`2026-11-13T14:03:42Z`. It keeps the shared front parent `4311:139557` and
rear frame `4311:139076`, with these measured grids:

| Page | Grid origin | Grid size | Card dimensions |
|---|---|---|---|
| Epson front | (55, 87.83999633789062) | 2330 x 3170 | 738.5999755859375 x 1034.4000244140625 |
| Canon rear | (158, 86) | 2310 x 3170 | 738.5999755859375 x 1034.0400390625 |

V10 was calibrated with nine white rectangles with black borders. Their measured
native bounds remain the saved output positions. The front grid may now be empty;
the sync independently checks its cell centers against those saved positions.
A partial or unexpected set of guides is rejected. Calibration guides are never
printed. The front PNG comes from full-size background instance `4317:8435`,
containing the shifted water at (53, 76) and the two rotated right-side staple
markers. The sync validates the parent frame and either the empty grid or complete
nine-guide set before exporting that child. The Canon PNG remains the complete native rear frame,
including its narrower grid, white gutters, left staples, top bar, and new
registration line `4643:106728`. Both PNGs are 2550 x 3300.

The release replaces only the two template PNGs. Existing card artwork, fixed
sheets, Conditions crops and insets, catalog restrictions, and Starter Kit flyers
are retained. Conditions insets move with the new front grid without resizing.
V10 keeps the per-page set/deck labels in the clear middle margin and the first
stock sheet's stock number; flyers stay unmarked. Printer transport is unchanged.

New jobs use V10 after activation. Every earlier version, including V9, retains
its literal geometry and pinned artwork for saved jobs and reprints. The refresh
does not rewrite saved manifests or send a physical test print.

## November 11 template alignment: immutable V9 layout

V9 follows Page_Templates snapshot `2420571525357308443` /
`2026-11-11T11:41:11Z`. Standard cards, Dive Packs, and separate holo
replenishment batches continue sharing front frame `4311:139557`
(`die-cut-front-epson-template`) and rear frame `4311:139076`
(`die-cut-rear-canon-template`). Both templates are complete native
2550 x 3300 PNGs. The front exports the empty water page; the rear exports all
nine backs, white gutters, staple marks, and top bar together.

The front grid is now (85, 62.84000015258789); the rear grid is
(146.39999389648438, 85.83999633789062). Each remains 2330 x 3170 with nine
centered cards. The front water moves with its grid to (83, 61), retaining
2337 x 3182 dimensions. V9 validation checks these measured positions and the
full shared template structure before accepting a sync. Existing fixed-sheet
crops and Conditions insets translate with the grid; their pixels, dimensions,
and source metadata stay intact. The refresh replaces only the two template
assets and retains the other 270 assets, catalog, booster holds, and flyer recipe.

Each V9 card sheet carries its component deck or Dive Pack set and page number
in the verified white side margin on both Epson and Canon pages. Repeated deck
copies include a copy number; Starter Kit pages name Coral Garden, Drop Off,
or Conditions. The first stock sheet also retains the full stock number.
Separate holo batches identify their set(s) and page count. Flyers stay unmarked,
and labels that cannot fit safely are omitted. PDF output and web previews use
the same label geometry without moving artwork or changing printer transport.

New jobs use V9 after release activation. Saved V1-V8 jobs and reprints retain
their pinned releases and exact geometry; no saved manifests are rewritten.
Native rear templates remain a single full-page image, with no reconstructed
backs or logo overlays. No alignment sheet or additional stock ticket is added.

## November 1 shared templates: immutable V8 layout

V8 releases use one pair from Page_Templates for standard cards and separate
holo replenishment batches: front frame `4311:139557`
(`die-cut-front-epson-template`) and rear frame `4311:139076`
(`die-cut-rear-canon-template`). The second front frame with sample cards is
not a template source. The shared front exports the complete empty page with
its water background; the shared rear exports its water, logos, staple marks,
and top bar as one native 2550 x 3300 PNG.

The measured front grid begins at (70, 62.84000015258789), and the rear grid at
(131.400390625, 85.83999633789062), in Figma pixels. Both grids remain 2330 x 3170
with nine centered native-size cards. V8 stores only `fronts` and `backs`;
holo batches resolve those same references. It rejects separate holo sources.
Only `print-template-front-background` and `standard-back-sheet` are needed.

V2-V7 remain supported with their original assets and geometry. Saved jobs and
reprints keep their pinned releases; new jobs use V8 after publication. Dive
packs retain named finished-holo pull instructions. The 217 card images and
51 fixed sheets retain their original provenance, including Conditions' reviewed
native insets. In V8 those insets move with the shared grid while keeping their
original dimensions; V7 keeps the old positions. The November 1 release had 270 assets.
Printer transport settings,
stock ticket suppression, and barcode receiving are unchanged.

## October 28 template alignment: immutable V7 layout

V7 follows the four Page_Templates grids in Figma snapshot
`2415372445419731966` / `2026-10-28T11:07:53Z`:

| Template | Grid x | Change from V6 |
|---|---:|---:|
| Ordinary Epson front | 145 | -5 pixels |
| Holographic Epson front | 95 | +15 pixels |
| Ordinary Canon rear | 65 | -15 pixels |
| Holographic Canon rear | 110 | -15 pixels |

All vertical positions, card sizes, grid sizes, and rotations stay unchanged.
The ordinary front water moves from x139 to x134, and the holo front water
moves from x71 to x86. The four native template PNGs are refreshed together.
The release retains all 217 approved card images and seven transparent Drop
Off sheets from the active artwork release, including their original per-asset
provenance. No artwork is made public.

V7 applies to new manifests after release activation. Saved V5/V6 jobs and
reprints keep their original geometry and private assets. To use the adjusted
templates, create a new stock build or prepare a new order. Ordinary Dive Packs
still use named finished-holo pull instructions; separate holo replenishment
uses the holographic pair. Printer driver settings and the calibrated Epson
page-placement transform are unchanged.

## Printer queue checks and missing-sheet recovery (October 26)

The local helper checks the exact configured Windows queue before sending each
PDF and monitors it while Sumatra runs and afterward. It requires three seconds
of quiet queue state between submissions, stops on reported printer/job errors,
and checks Windows PrintService event 372 for the exact PDF path and printer.
The total queue/submission budget is ten minutes; the application itself is
limited to two minutes. No print settings, resolution, or placement change.
Optional per-route `queueGuard` settings accept `timeoutMs`, `pollMs`, and
`quietMs`; the defaults are 600000, 1500, and 3000 respectively.

Each attempt writes a private receipt under
`.private/manufacturing/print-receipts/<attemptUUID>.json`, including source and
prepared PDF hashes, application exit status, matching Windows job IDs when
observed, and bounded queue/error evidence. A fast job can disappear between
polls. An empty queue or successful application exit does not prove that ink
reached the paper. Receipts explicitly retain `physicalPrintConfirmed: false`;
the full requested batch continues automatically without per-sheet paper checks.
Inspect physical output during finishing and the final quality check.

For a blank or damaged page, open the original job's **Reprint pages** tab.
After the current print attempt finishes, select the Epson front or Canon back
for each affected sheet, choose a reason, and reprint the selection. Each
replacement uses the saved cards, artwork release, and positions. Use the
job's recovery controls to review an interrupted attempt first.

Before a driver update, stop the helper only while no approved work is pending,
check every Windows queue is empty, and back up the printer preferences and
calibrated device capabilities. Afterward verify the exact queue/port, paper,
color, one-sided settings, and Epson `expectedDevice` values below before
restarting the helper. A driver update is not evidence that a physical blank
sheet issue is resolved; inspect the next operator-requested output.

## October 26 template shift: immutable V6 layout

V6 moves the ordinary Epson front grid from x135 to x150: every card moves
15 pixels right (0.05 inch at 300 DPI). The water inside the native front-page
background moves separately from x119 to x139. The ordinary Canon rear and
both holographic templates retain their previous geometry. V5 remains supported
with its original offsets; saved manifests and reprints keep their pinned release.
Publishing V6 changes the default for newly created jobs, without rewriting an
existing manifest or retrying a blocked job.

The template-only refresh retains the 217 approved card PNGs and seven Drop Off
sheet PNGs from `figma-2414718747195682930-26c3b0d2-f8014107`, whose Figma snapshot
is `2414718747195682930` / `2026-10-26T17:23:49Z`. Its four native template PNGs
come from snapshot `2414752317081305228` / `2026-10-26T18:41:52Z`.
`templateRefresh` records the baseline release/hash and the new template snapshot;
`assetProvenance` identifies each retained or refreshed asset. The top-level
`figmaSnapshot` continues to describe the retained artwork baseline. This is a
template update, not a claim that every card was re-exported from the later file.

The normal sync scope includes all fifteen manufacturing products: seven decks,
all three Dive Packs, Conditions, Starter Kit, and the accessory products. Its
272 private assets comprise 217 eligible card printings, 51 fixed sheets, and four
ordinary/holo template assets. Keep the complete scope in subsequent refreshes.
The direct CLI can export other scopes explicitly; publishing a narrower scope
replaces availability for new jobs rather than merging the previous release.

## Expansion-deck artwork and Drop Off sheet names

The owner approved printing cards bearing PRERELEASE in expansion decks on
October 26, 2026. Preserve those labels in the exported artwork. Fixed decks
use their complete numbered Figma sheets; they do not filter cards by the
booster catalog's prerelease metadata. A complete verified sheet release is
still required before an expansion-deck job can print.

Drop Off's seven sheets are displayed as `sheets-drop-off-1` through
`sheets-drop-off-7`. Their stable private keys remain `sheet-blue-water-1`
through `sheet-blue-water-7`, and the store product ID remains `blue-water`.
This preserves previously saved jobs and reprints. The private keys retain the
older Blue Water identity; saved Figma node IDs determine the actual export source.

Fixed sheets export transparently so the cutter template's water shows around
each card. For ordinary full-page sources, keep the sheet and every ancestor of
its `card_backs` grid free of visible fills. Sync rejects opaque exported ancestors
before exports, cached-release reuse, or publication. All sheet exports use absolute
frame bounds; standalone cards and template assets retain their existing bounds.
Card-instance fills and artwork remain unchanged. Saved releases retain their
original pixels and geometry.

Coral Garden uses the replacement October 28 sheets, whose card grids are nested
inside `Group 134`. Only each explicitly mapped `card_backs` grid is exported; the
outer page, water background, and separator marks stay intact in Figma and are
excluded from the grid PNG. The grid is padded without resampling onto transparent
2550 x 3300 Letter pixels at its measured origin rounded to whole pixels. Saved
`sourceGeometry` records the export node, measured bounds, integer padding, original
card rectangles, and fractional crop translation. These source-only translations
do not move the approved V7 printer positions. Coral's measured larger card sizes
are accepted only for its own sources. Its final sheet includes eight cards/inserts
and excludes the reviewed empty ninth frame; historical nine-slot releases remain
readable for exact reprints.

Darkness Shroud sheet 1 and Open Ocean Hunt sheet 1 each contain a reviewed,
childless white frame in source slot 3. Their mapped `omittedNodeIds` exclude only
those two empty frames from new crops while retaining the original PNG pixels.
New artwork, text, or effects on either frame stop synchronization for review.
The remaining eight crops keep reading order; saved nine-crop releases remain
valid. The source mapping and published asset metadata record the exclusions.

## Conditions card borders - October 29, 2026

Conditions now uses the replacement Letter sources `4335:335039` and
`4335:335350`, exporting only grids `4335:335041` and `4335:335352`. The
source page backgrounds remain in Figma. Each grid contains nine cards measuring
698.400024 x 977.760010 pixels, with the first row starting at approximately
x189.1333/y105.0967 on the Letter page. These smaller native rectangles preserve
the owner's new water borders.

The padded private PNG stores crop coordinates in `positions`; integer padding
is recorded in `sourceGeometry`. A separate `outputPositions` array stores the
original, unshifted page-relative rectangles. Conditions fronts use those exact
output rectangles instead of expanding the artwork to the generic V7 card slots.
The native Canon rear page and every other product retain their existing layout.

Release validation and print preflight require the new source/grid identities,
the measured card sizes, and agreement between output positions, original source
rectangles, and translated PNG crops. Missing or inconsistent metadata stops
preparation. Historical Conditions releases without these overrides retain their
original placement for reproducible reprints. Normal recurring sync saves the
Conditions overrides along with each new export.

## Reef, Deep, and Oceanic boosters activated - October 20, 2026

The combined Reef, Deep, and Oceanic release was published and verified live
on October 20 at 22:07 UTC. The active private artwork release is
`figma-2412558910773503874-2b178ed5-b0078790`, pinned to Figma version
`2412558910773503874` and modification time `2026-10-20T21:26:10Z`.
It contains 219 private assets: 217 card printings, the tuned Epson front
backdrop, and the complete Canon rear page. All three booster products passed
artwork-availability checks. Earlier interrupted exports remain in private
diagnostic folders and are not approved releases.

| Set | Eligible printings | Common | Uncommon | Rare | Holo Rare | Prerelease printings |
|---|---:|---:|---:|---:|---:|---:|
| Reef | 95 | 32 | 30 | 18 | 15 | 16 |
| Deep | 59 | 19 | 14 | 11 | 15 | 54 |
| Oceanic | 63 | 26 | 17 | 15 | 5 | 54 |

All three pools already allow finished cards bearing PRERELEASE. Preserve that
stamp in the source exports. The existing eleven unfinished-artwork exclusions
remain unchanged, including Deep 060-062 and Oceanic 064. The recipe remains
five commons, three uncommons, and one premium slot with a 25% holo chance.
Fixed-deck sheets are outside this combined booster scope and remain held
until a complete release includes their artwork.

The owner-approved source corrections are complete and visually verified.
Krill (`ocean-057`) and Silverside (`ocean-060`) no longer show obsolete,
duplicate ability text; their correct abilities remain visible. Clipping contains
the decorative glow without changing the photograph or template's absolute
geometry, or the 750 x 1050 outer card bounds. Their clipping frames are
`4281:118099` and `4281:118100`.

Bamboo Coral Stage 2's regular component `1929:17148` contains clipping frame
`4279:84807`, which encloses the photograph and template instance. The change
propagates through linked holo instance `4130:33732` inside `3962:57784`;
no instance was detached. Regular `deep-030` still displays `30/62`, and holo
`deep-013` still displays `13/62`. These three source corrections affect four
printing exports because Bamboo has regular and holo variants. Both blue water
backdrops are visible again: Epson front `4116:234587` and Canon rear
`4244:451220`. Only their visibility changed; their tuned geometry remains
unchanged. Both templates passed the strict snapshot and layout guards for
this release.

The complete manufacturing suite passed all 167 tests with no failures or
skips, including 15 regression tests for source snapshot protection. These
checks cover cache provenance, template validation before unchanged skips,
publication guards, and compatibility with existing published releases.

All 219 PNGs passed checksum, CRC decoding, and dimension checks. The exact
eleven unfinished-artwork exclusions were verified, and the four corrected
exports passed transparency checks and differ from their earlier artwork.
Four local Deep/Oceanic rare and holo booster proofs each contain nine distinct
cards from the correct set: five commons, three uncommons, and one premium.
Their twelve single-page PDFs use Letter size, and all four work-ticket QR
codes decode successfully. The complete 2550 x 3300 Canon rear is opaque; its
native pixels match the image embedded in the PDF. Fronts, backs, and tickets
passed visual review.

The live database manifest matches the verified local manifest exactly:
SHA256 `208bebe1dc89e1921806f8b5356a490365aaa8939eec6f4eb487df5214e3a6d9`.
The Supabase artwork bucket remains private (`public: false`). Anonymous access
to four representative assets was denied; authenticated downloads of the rear
page, `deep-013`, `ocean-057`, and `ocean-060` matched their recorded checksums.

The pre-publication queue check found no approved runnable jobs without an
assigned release. After activation, all five existing jobs retained their
states, pinned releases, and saved draw hashes. This work created no orders,
physical prints, or buyer notifications. The ignored
`.private/manufacturing/deep-oceanic-2026-10-20/` directory contains local proofs
and verification receipts.

Create a **new** stock build in
[Manufacturing](https://searealm.com/admin/manufacturing), choose a Reef, Deep,
or Oceanic Dive Pack, and click **Send to printers** on its workshop job.
The saved draw uses the complete eligible pool for that set, including its
finished prerelease cards. Scan the work-ticket QR to continue manufacturing;
receive the finished batch into inventory after its checklist is complete.

Publishing inserts an immutable release and updates the active-release setting.
It does not send jobs to printers or retry blocked work. Existing job releases
and saved draws stay pinned. A job blocked before its first manifest needs an
explicit **Retry** to use newly available artwork; jobs with saved manifests
retain their original release on retry or reprint. An already approved queued
job with no release assigned can adopt the active release on its next agent
poll, so check the queue before claiming an activation will produce no prints.

## Tuned printer templates activated - October 19, 2026

At this activation, the private artwork release became
`figma-2412156090472208619-ee3b0b94`, pinned to Figma version
`2412156090472208619`. Its 97 assets include all 95 eligible Reef printings,
the tuned front ocean backdrop, and the complete Canon rear page.
The V4 layout preserves the Epson grid's native positions and 0.35 degree
clockwise rotation. The Canon PDF embeds the complete opaque rear export,
including blue water and all nine white logos, once at actual size.

All 137 manufacturing tests passed. Every exported PNG passed checksum and
image validation; the rendered front, rear, and work-ticket proofs were
visually checked. The rear PDF's embedded pixels matched the native Figma
export exactly, and the ticket QR decoded successfully. The live release
matches the verified local manifest. Its storage bucket remains private;
anonymous artwork access was denied and an authenticated download matched
the recorded checksum.

The existing **SeaRealm Manufacturing Agent** Windows task was started with
the updated renderer after confirming there were no approved pages waiting
to print. Both printer queues were empty. No production jobs, stock movements,
buyer messages, or physical prints were created by this update. At this
checkpoint, Reef-only printing was enabled; test orders and buyer notifications
remained off. New Reef stock builds used the tuned templates after staff chose
**Send to printers**. Existing saved jobs retained their original cards, artwork
release, and layout, including on reprints.
The ignored `.private/manufacturing/template-update-2026-10-19/` directory
contains local proofs and verification receipts.

## Initial Reef printing activation - October 14, 2026

At initial activation, the private artwork release was
`figma-2410259424823644926-49a271a8`, pinned to Figma version
`2410259424823644926`. Its 98 assets include every eligible Reef printing (95),
the transparent card-back artwork, and both ocean backgrounds. All PNG hashes,
dimensions, and CRCs passed. The Letter page proofs were rendered at 300 DPI
and visually checked, including the updated regular/holo Great White and the
white logos over ocean backs. The sample ticket QR decoded successfully.
The storage bucket is private; an anonymous printable-artwork request was
denied, and an authenticated download matched its recorded hash.

The catalog still contains all 217 eligible printings. Deep, Oceanic, and fixed
decks with missing assets are held before a draw. Reef packs use five commons,
three uncommons, and one rare slot with a 25% holo chance. Finished prerelease
cards remain eligible; the approved unfinished cards remain excluded.

The Windows task **SeaRealm Manufacturing Agent** is installed and running. It
starts at user login and checks for approved jobs every 15 seconds while this
PC is awake and signed in. Fronts route to `ET-8550 Series(Network)`; separate
backs and the work ticket route to `Canon MF750C II Series UFR II`. Profiles use
Letter paper, actual size, and simplex printing. Holo stickers remain a manual
checklist step.

For the first print after kiosk rollout, open `https://searealm.com/admin/manufacturing`,
tap **Reef Dive Pack** once, then **Send to printers**. The agent saves the
random card selection before rendering and printing. Use **View job** to open
the finishing checklist.
Finished inventory increases only after the batch is checked and received.

Only `MANUFACTURING_ENABLED` was switched on. Test-order intake and buyer
manufacturing notifications remain off. Activation created no jobs, stock
movements, buyer messages, or physical prints; the existing job was unapproved.
The ignored `.private/manufacturing/` directory holds the activation receipt,
release checks, and local QA proofs.

## Local printer connection and test - October 14, 2026

The owner confirmed the printer profiles. The ignored local `printers.json`
now has `calibrationConfirmed: true`. The existing device credential was
registered as `MANUFACTURING_AGENT_TOKEN` on Worker `seapals`, using secret
stdin and the owner's explicit approval. Agent authentication succeeded; a
single agent poll returned `disabled`. All three manufacturing switches were
false at that stage. No physical print, live job, stock movement, or buyer notification was
created by these checks.

A full artwork release is not required to test the local printers. The prepared
private packet is `.private/manufacturing/printer-test/reef-one-pack/packet.json`.
Its three one-page Letter PDFs contain one saved Reef booster draw, its backs,
and a clearly labeled local test ticket. It uses cached card fronts plus the
current ocean backgrounds and transparent white logos. It is a mixed-source
printer test, not a production artwork release. The saved draw is unchanged:
five commons, three uncommons, and one rare, with no holo in this sample.

The preview is `printer-test-preview.pdf` in that directory. All three pages
were rendered and visually checked; the ticket QR decoded correctly. This QR
uses a local preview UUID and cannot update a live workshop job.

From the repository directory:

```powershell
# Validate all PDFs and routes without printing or creating a receipt.
node scripts/manufacturing/print-local-test.mjs --packet .private/manufacturing/printer-test/reef-one-pack/packet.json --config .private/manufacturing/printers.json

# Physically print exactly this packet: Canon ticket, Epson front, Canon back.
node scripts/manufacturing/print-local-test.mjs --packet .private/manufacturing/printer-test/reef-one-pack/packet.json --config .private/manufacturing/printers.json --print
```

The local-only command checks every PDF checksum, page count, Letter size,
private path, executable, and single-copy printer profile before submission.
It requires actual size, simplex, Letter, and an explicit color mode. The
Canon ticket uses its configured tray, which is currently the backing-sheet
tray. An exclusive, durable `print-receipt.json` prevents repeated or concurrent
submissions. An uncertain result stops the packet; inspect the paper and queue
instead of deleting that receipt and retrying. Printer acceptance is not proof
that paper physically printed. No staff token, agent token, or online artwork
release is needed for this local command.

The local printer packet does not exercise QR-driven manufacturing status
updates. The subsequent Reef activation above completed the private release
publication and enabled the admin **Send to printers** workflow.

## Database setup completed — October 5, 2026

Applied `supabase/manufacturing.sql` successfully to the existing SeaPalsTCG
production project (`ehlrzpcusxsbdsddyykm`) through the Supabase SQL Editor.
The migration ran in one transaction. No existing orders were backfilled.

All nine checks in the original `supabase/manufacturing-verify.sql` passed: four tables,
row-level security, restricted client access, server access, all thirteen
server-only functions, the paid-order/fulfillment trigger, the settings row,
the private artwork bucket, and the restrictive storage policy.
Authenticated server API reads also succeeded; the website's public key was
denied access to all four manufacturing tables. The queue, release, and buyer
notification tables were empty after setup, with no active artwork release.

Applied migration SHA-256:
`ae50c1d9e8047878452423c0d85ca5b4f2905ae5697953517c35194dce47f508`.
The migration is saved in the project's SQL Editor. Future database checks can
use the read-only verification file; no print jobs or buyer messages are needed.

## Inventory database extension completed — October 6, 2026

Applied `supabase/manufacturing-inventory.sql` to the same production project.
All eleven updated verification checks passed: seven tables with restricted
client access, eighteen server-only functions, the refund reservation-release
trigger, and valid finished-stock counters. Read-only server API checks also
verified the new order relationship and inventory endpoint; public reads were
denied. All fifteen finished products start at zero. Checkout capacity was
compared with its pre-migration snapshot and is unchanged. No workshop jobs,
stock movements, or stock operations were created in production by testing.

Applied inventory migration SHA-256:
`68fbe8f008aa8e33f012453a5e3fe4da29d2edd58a55f94aaeb874021a330c42`.

For a new database, apply `manufacturing.sql`, `manufacturing-inventory.sql`,
then `manufacturing-dispatch.sql` and `manufacturing-receiving.sql`, in that order. Always reapply the later
migrations after rerunning an earlier one: each replaces shared job functions.
The migrations are rerunnable without resetting stock, saved cards, or dispatch
approval.

## Sending work to the printers

Applied `manufacturing-dispatch.sql` to the existing production Supabase project
on October 13, 2026. All thirteen read-only verification checks passed, including
nineteen server-only functions and the claim/submission approval gates.
Migration SHA-256:
`d4a95136f3de0fbe11891b66b3e72d053758050672df102b0c5d7f8ce2064100`.

**New print order** sends `build_and_send_stock` with a request ID and the
selected product quantities. The database creates and approves the print job
in one transaction. Retrying the same request returns its original job number.

Paid-order jobs and stock builds created through the older two-step flow
can still be opened from **Print jobs**. Review the quantities from stock
and to make, then tap **Send to printers**. The database records one approval
timestamp. Repeated clicks return that original request and cannot create a new
draw, duplicate a print, retry blocked work, or restart completed work.

```json
{"action":"send_to_printers","orderId":"<workshop-job-uuid>"}
```

This authenticated `POST /api/admin/manufacturing` action applies to customer
orders and stock builds. Approval does not consume inventory or notify a buyer.
Printing still waits for the global printing switch and the local agent.
The authenticated dashboard refreshes the queue and selected job every five
seconds while visible. It shows waiting, preparation, submission, and review
states with sent/total counts. Successful submission means the local print
helper handed the job to Windows; it does not confirm that paper emerged or
printed correctly. No routine paper confirmation is required between pages or
before gluing. Resolve actual interrupted attempts and use the per-side reprint
controls for blank or damaged sheets; quality checks still precede packing.
Background refreshes cannot send, retry, reroll, or confirm a job.
The first eligible agent claim generates and saves randomized packs for the
shortfall; retries and explicit reprints use those saved contents. Fully stocked
orders need only their work ticket. A blocked preparation must be retried
explicitly; a repeated Send request does not clear it. Reasoned reprints after
initial approval keep the existing reprint workflow.

The dispatch migration leaves existing jobs unapproved too. The agent must
check approval both when claiming a job and immediately before every new spool
submission, including an old lease acquired before the migration. An already
submitted physical print can still finish; its late acknowledgement remains
recordable. Ordinary website users cannot call the dispatch database function.

## Historical implementation checks

These dated checkpoints record the state at each check. The current activation
status is in the Reef printing section above.

- October 14, transparent card backs: the owner confirmed white logos over the
  blue ocean backdrop. Removed only the white fills on source frame
  `3758:338124` and its grid `3758:338139` in Figma. All nine logos and source
  dimensions are unchanged; the existing renderer already preserves PNG alpha.
  The transparent proof exposed the old sheet-guide group (`3758:338125`),
  whose white marks previously disappeared against white. That group is now
  hidden so the source crop contains only the logo.
  Live REST metadata confirms both fills are empty. Figma still reported
  version `2410243403523590401` while `lastModified` advanced to 16:04:28 UTC;
  an explicit request for that version also returned the updated fills. Keep
  the earlier candidate/proofs intact. A subsequent complete export must use
  a fresh cache and verify the source timestamp/content, rather than treating
  that version number alone as proof that cached artwork is current.
  The new back-only proof is saved as `LOCAL-LIVE-TRANSPARENT-BACK-QA.pdf` in
  `.private/manufacturing/live-proofs/transparent-back-2026-10-14T16-15-34-859Z/`.
  It uses current native PNG exports, with identical source/template node
  fingerprints before and after export, and is explicitly a local proof.
  No production artwork release or printer job was created.
- October 14, updated template snapshot: native exports pinned to Figma version
  `2410243403523590401` contain the two ocean backdrop layers and the six
  previously flagged card printings. The backdrop renderer uses saved v3
  templates, preserves the cutter positions and white outside margins, and
  omits guide marks and labels. All 105 manufacturing tests pass, including
  legacy v1/v2 rendering, backdrop validation before a draw, PNG corruption,
  separate front/rear backgrounds, and ocean in an unused card slot.
  Candidate assets and their provenance are retained in ignored
  `.private/manufacturing/candidates/2410243403523590401/`; they are not a
  complete or published release. Five photo windows are corrected. Holo
  Bamboo Coral (`deep-013`) still extends outside its picture window, and
  Krill (`ocean-057`) and Silverside (`ocean-060`) still contain faint duplicate
  ability text. Finish those source edits before exporting the next complete
  private release. The earlier incomplete release and saved proofs are preserved.
- The updated local proof is
  `.private/manufacturing/candidates/2410243403523590401/local-v3-artwork-qa/LOCAL-ARTWORK-QA-v3-bundle.pdf`.
  Its three Letter pages use six reviewed card sources plus three explicitly
  repeated samples, the new backgrounds, and a QR work ticket. This is an
  artwork fixture, not a random booster or live job. The QR decodes from the
  rendered PDF. The native back artwork also changed from blue/black lettering
  to a nearly white embossed logo on white; its intended appearance needs
  review. The renderer preserves that source appearance.
- The isolated Next/Cloudflare build passed and backdrop support was deployed
  as Worker version `0bd71995-d1e0-4fd4-bf33-223018fd40d0`. The staff API returned
  HTTP 200 afterward; printing, test-order manufacturing, and buyer manufacturing
  notifications remain disabled. The existing job is unapproved, finished and
  reserved stock are zero, and no artwork release is active.
- October 14: the initial private export contains 266 of 269 required assets:
  all 217 eligible card printings, the shared back, and 48 of 51 fixed sheets.
  Those assets are uploaded privately, but there is no published or active
  release. Three native PNG exports return Figma server timeouts; see the
  recovery checkpoint below. Alternate SVG output failed visual comparison
  and has not been accepted into the release.
- The private real-artwork review bundle now contains 14 Letter pages: Reef,
  Deep, and Oceanic booster fronts, backs, and tickets, plus both Conditions
  fronts, their backs, and its ticket. All four saved manifests are preserved.
  Each booster has 5 commons, 3 uncommons, and 1 rare slot from its own set;
  the 25% holo policy is unchanged. Ticket QR codes decode, but their preview
  UUIDs do not identify live workshop jobs. The bundle is saved under ignored
  `.private/manufacturing/artwork-preview/figma-2409981651040810260-daaea18f/`
  as `LOCAL-PREVIEW-review-bundle.pdf`.
- October 14: commit `5f389de` passed the isolated Next/Cloudflare build and was
  deployed as Worker version `394be2ba-3437-41e0-8bd1-87bc2437c8a9`. The live staff
  API returned HTTP 200 afterward. Printing, test-order manufacturing, and buyer
  manufacturing notifications remain disabled; the existing job is unapproved
  and finished/reserved stock remains zero.
- October 14: all 51 fixed source pages were checked against the pinned Figma
  version. Source crops retain their measured sizes, including the two smaller
  Robotic Survey instances and the slightly taller card instances. The three
  final pages for Murky Water, Stinging Fortress, and Disruption contain eight
  cards; their ninth front slot stays blank. Other pages still require nine.
  These source differences do not change the front or rear cutter templates.
  The actual Murky Water final-page preview was rendered and visually checked:
  eight front crops, a fully blank ninth front slot, nine backs, Letter pages,
  and a readable ticket QR all passed. Its ticket labels it as a local page-only
  review, with no production job attached.
- Real-artwork Reef, Deep, and Oceanic booster previews now contain saved random
  draws from their complete eligible pools. Each has a Letter front, back, and
  QR work ticket. A separately labeled deterministic holo demonstration shows
  the manual sticker checklist; it does not alter the 25% production pull rate.
  All four ticket QR codes decoded from the rendered PDFs. These are private
  local previews with no live workshop jobs or printer submissions.
- October 14: all 95 manufacturing tests passed in the isolated checkout,
  including bounded export concurrency, checkpoint serialization, transient
  failures, immediate scheduling stops after authentication or rate limits,
  audited source-crop sizes, and eight-card final-page rendering.
  The real-artwork Deep preview uses a saved random draw from the complete
  59-printing Deep pool. Its front, back, and work ticket are Letter pages;
  the QR decoded correctly from the rendered PDF. This preview has no live
  workshop job and sends nothing to a printer.
- The real-artwork preview exposed a Figma source issue on Bamboo Coral
  `deep-044`, `deep-033`, `deep-030`, and holo `deep-013`: the image spills
  beyond the card's artwork window. The pinned Base metadata confirms an
  image outside that window; the other three show the same visible spill.
  Correct these masks in Figma and publish a new artwork version before
  physical production. The 750-by-1050 PNGs and cutter placement are correct;
  changing page geometry would not repair the source. Details and visual
  evidence are in ignored `.private/manufacturing/source-artwork-review.json`.
  Oceanic's real-artwork preview also shows image spill and faint duplicate
  ability text in the source PNGs for `ocean-057` (Krill) and `ocean-060`
  (Silverside); these findings are recorded in the same review. Its saved draw
  used the complete 63-printing Oceanic pool, and its rendered QR and Letter
  pages passed verification too.
- October 13: the Figma API and staff manufacturing API returned HTTP 200
  using the credentials in the ignored local environment file. All three
  manufacturing switches remain false. Private artwork export is in progress;
  no release has been published at this checkpoint.
- October 13: all 67 manufacturing tests passed, including approved unfinished
  artwork exclusions, printable prerelease cards, manual dispatch, duplicate
  clicks, old leases, refunds, frozen draws, new cutting-template
  rendering, and legacy layout compatibility. The isolated current-main
  checkout passed all 2,400 repository tests. Synthetic front/back PDFs were
  rendered and visually compared with the supplied Figma templates; these
  were preview files only. The offline browser walkthrough confirmed separate
  approval for customer orders and independent stock builds.
- At the October 13 checkpoint, the live database had one existing workshop job,
  no approved jobs, zero finished/reserved units, and no active artwork release.
  No production job was sent by the implementation or its verification.
- Before the main-branch push, an isolated checkout containing this integration
  and its required rarity definitions passed all 2,361 repository tests and the
  Next/Cloudflare production build. Its source-map check also passed using the
  tracked `scripts/manufacturing/figma-holo-sources.json`; no scratch artifact
  directory is needed to run the exporter.
- All 35 manufacturing tests pass, including seven finished-inventory tests
  using the real migration and service boundary against embedded PostgreSQL
  (PGlite). Coverage includes independent builds, duplicate receipts, competing
  reservations, shortages, stock-only orders, cancellation/refund release,
  packing consumption, and test-order isolation. The base migration covers
  duplicate payments, claims, immutable manifests, revision conflicts, refunds,
  access restrictions, and email retry expiry. The current full repository run
  passes 2,401 of 2,402 tests; the unrelated Cleaner Shrimp metadata expectation
  in `src/app/simulator/updatedCardArtworkRules.test.mjs:77` fails against existing
  card data changes. The earlier October 5 full-suite run passed.
- The Next and Cloudflare production builds passed. The offline browser walkthrough confirmed
  printing → glue → cut → manual holo → QC → packing, including a phone viewport.
- The inventory browser walkthrough completed an independent two-unit stock
  build and verified that receiving it adds two available units and clears the
  build queue. The offline sample order reserves three of five boosters and
  prints only the remaining two. These demonstrations use local fake data.
- The generated Letter work ticket was rendered and visually checked. Its QR
  was decoded from the rendered PDF and points only to a staff order URL.
- A private `searealm-manufacturing-private` bucket was created in the existing
  Supabase project. A temporary test object was uploaded, authenticated download
  and metadata were verified, public download was rejected, and the test object
  was removed. R2 is not enabled on this account; Supabase Storage is the default.
- Official portable SumatraPDF 3.6.1 was downloaded to `.private/manufacturing/tools`.
  Windows verified its Authenticode signature. No printer job was submitted.
- `.private/manufacturing/printers.json` and `agent.env` were prepared. The device
  token is a separate random credential. The initial profile gate was `false`;
  see the October 14 connection and test status above for the later confirmation.

## Barcode receiving and finished holo pulls - October 24, 2026

Apply `supabase/manufacturing-receiving.sql` after the dispatch migration.
It removes automatic batch credit from the stock packed event, adds private
product-barcode mappings, and posts reviewed partial receipts atomically.
The existing staff token protects both operations:

`{"action":"set_product_barcode","barcode":"<actual packaging code>","productId":"reef-dive-pack"}`

`{"action":"receive_stock","id":"<stable receipt uuid>","orderId":"<stock job uuid>","items":[{"barcode":"<actual packaging code>","quantity":2}],"qualityConfirmed":true}`

The same receipt UUID and payload must be reused after a lost response. Product
codes preserve leading zeros and cannot be reassigned to a different product.
Shared SKU barcodes cannot identify duplicate scans of one physical pack; staff
review the scanned count. No real barcode numbers are seeded by this migration.

New manifests pin `holoHandling: "pull-finished"`: the holo front slot contains
its name and collector/set number. As of November 7, 2026, this is a packing
instruction rather than a required confirmation. Existing `holo_pulled` history
is retained, and pull-finished jobs can pass QC without recording each pull.
Saved older sticker-mode manifests still print their original holo artwork and require
`holo_applied`. Restart the local printer helper after installing the updated
renderer, before the server begins generating new manifests. No art release,
pull-rate, printer-driver, or template-geometry change is needed.

Production database verification on October 24: all 14 read-only checks passed
(8 private tables, 21 server-only functions). Migration SHA-256: `a3824bb2658eb961924b0243d9b9ac6bceb906304f51b74a89112f1c146430ad`.
Saved draws, job states, stock balances, and movement records matched the
pre-migration baseline. The local helper was updated and restarted with no
new dispatches. The full manufacturing suite passed 196 tests; the final
receiving/API/UI suite passed 35 after review fixes. Three holo PDFs were
visually checked, and the offline scan flow received 1 then 2 demo packs.

## Finished inventory and independent builds

`supabase/manufacturing-inventory.sql` extends the original migration. It adds
finished-product stock, a movement ledger, and standalone workshop jobs without
creating purchase orders or buyers. Stock begins at zero; the previous
`store_inventory` capacity numbers are not physical counts and are not copied.
The existing checkout production-capacity limits are unchanged.

To manage finished stock in the workshop:

- Use **Inventory → Record stock change** for an opening count, finished goods made
  outside the system, damage, returns inspected for resale, or event sales.
  Enter a positive or negative change and a reason. Stock reserved for an
  order cannot be removed. The ledger records every change.
- Use **New order** to select up to 100 units, then tap **Send to printers**.
  This uses the existing private artwork, Epson fronts, Canon backs,
  and manual finishing checklist. Packs keep the same odds
  and saved draw. Printing and packing do not credit stock. Scan each good
  packaged product in **Receive packaged products**, review the count, confirm
  quality, and receive that count. Partial receipts leave failed units outstanding
  for reprinting. A stock build never emails a buyer.
- Paid live orders atomically reserve available finished products. Ordering
  five boosters when three are available reserves three and generates only
  two new boosters. Fully stocked orders need only the work ticket and stock
  picking/QC/packing checklist; they do not need new artwork or a new draw.
- Stock builds in progress are displayed separately and cannot be reserved
  as finished goods. Allocation is saved for the order: later receipts do not
  silently replace a pinned production plan or change booster contents.
- Packing a customer order consumes its reserved goods once. Cancellation,
  refunds, and disputes release unused reservations and block the job for
  review. An already packed order does not create a returned item automatically.
  Reconcile physical returns and record an explicit stock change.
- Whole products are tracked independently: a Starter Kit is one finished kit,
  not an automatic conversion of loose deck/dice stock. Individual cards,
  component conversion, and low-stock automatic replenishment are not enabled.

The existing staff token authenticates these hooks at
`POST /api/admin/manufacturing`. Keep one UUID per operation and reuse it if a
request's response is lost. Reusing an ID with different contents is rejected.

```json
{"action":"build_stock","id":"<uuid>","items":[{"productId":"reef-dive-pack","quantity":10}]}
```

```json
{"action":"adjust_stock","id":"<uuid>","productId":"reef-dive-pack","quantity":5,"reason":"Opening shelf count"}
```

`GET /api/admin/manufacturing` includes `stock` (on hand, reserved, available,
and remaining planned quantities), registered `barcodes`, and recent `movements`. Job details include `job_kind` and the
saved `inventoryPlan` and `received_quantities` by product. The staff UI retains an uncertain operation for retry,
including across refreshes. Stock builds never insert into `store_orders`.

## Activation checklist and remaining rollout

1. Reef printing is enabled with `MANUFACTURING_ENABLED=true`.
   `MANUFACTURING_ALLOW_TEST_ORDERS` and
   `MANUFACTURING_BUYER_NOTIFICATIONS_ENABLED` remain false. Existing store,
   Supabase, and Resend configuration remains in use. No R2 billing activation
   or bucket binding is needed.
2. Completed October 14: the Worker secret `MANUFACTURING_AGENT_TOKEN` matches
   the private `agent.env` file. Future rotations must use secret stdin. Do not put it in
   `NEXT_PUBLIC_*`, the QR, a tracked file, or browser JavaScript. The staff
   screen reuses `STORE_ADMIN_TOKEN`; both tokens must be at least 24 characters.
3. Keep `FIGMA_ACCESS_TOKEN` with file read access and `STORE_ADMIN_TOKEN`
   in the ignored local `sync.env` for unattended export and publishing. Both
   credentials were verified on October 13. The Figma connector's connection
   is not a reusable credential for a scheduled Node process.
4. The combined Reef, Deep, and Oceanic booster artwork scope is published
   and verified. Fixed-deck artwork is outside this release. For later updates,
   export and validate every included product pool before publishing it; the
   active release must contain all pools that should be available together.
   The owner-approved eleven unfinished printings below are excluded until
   their sources are mapped and validated; finished prerelease cards remain
   included. Any other missing mapping must be resolved. The script pins the
   Figma version and modification time for every export and checks collector
   numbers, dimensions, sheet positions, and checksums.
5. Use the established Epson and Canon printer profiles with Letter, actual
   size, simplex, and the intended trays/media settings. The owner opted to
   skip the separate alignment-check print on October 5, 2026. That print is
   optional; it is not a database setup or activation prerequisite. The owner
   confirmed the profiles on October 14 and `calibrationConfirmed` is now true.
   The local three-page printer test above is ready without a full release.
6. The Windows startup task is installed and running. Create an independent
   stock build for a product included in the active release; paid test-order
   intake is not needed. Click Send to printers for that job, confirm both
   physical printer outputs, and
   scan its work-ticket QR. Unapproved jobs remain waiting. Enable buyer
   milestone emails separately after the physical workflow has been confirmed.

No live buyer emails or physical prints were sent during implementation.

## Earlier artwork release recovery checkpoint

This checkpoint predates the October 14 source corrections and ocean
backdrops. It preserves the older version for reproducibility; completing it
would not deliver the updated artwork. The next production release needs a
fresh pinned source map. The later V3 full-catalog scope needed 271 assets,
including both backdrops; its Reef-only scope needed 98. Current V4 scopes use
the complete rear page and one front backdrop: 270 assets for the full catalog,
219 for all three boosters, or 97 for Reef alone.
Do not mix the updated candidate PNGs into this older release or overwrite its
saved manifests.

The approved release is `figma-2409981651040810260-daaea18f`, pinned to Figma
version `2409981651040810260` (file last modified October 13, 2026 at 23:14:07
UTC / 7:14:07 p.m. Eastern). Its source hash, cached PNGs, upload journal,
and restart instructions are retained in ignored `.private/manufacturing/`.
No exporter or diagnostic render process remains running at this checkpoint.

The remaining sheets are:

| Source | Figma node | Required image |
|---|---|---|
| `sheet-blue-water-5` | `2224:312946` | 2550 × 3300 PNG |
| `sheet-blue-water-7` | `2224:312950` | 2550 × 3300 PNG |
| `sheet-stinging-fortress-4` | `2363:254617` | 2550 × 3300 PNG |

Individual page retries with a longer client deadline reached Figma's HTTP
504 after about six minutes. A native child PNG and a PDF export also timed
out. SVG sources downloaded, but a Chrome rendering of the Blue Water 6
comparison sheet changed the verse lettering and coral textures. The pinned
node metadata confirms the native PNG's small white italic verse label;
the SVG's large cyan outlined label is unsuitable. Keep those SVGs and their
derived PNGs diagnostic-only. Do not use `--allow-incomplete` to bypass this
checkpoint or mix a newer Figma version into the saved release.

To recover manually, export the three full frames above as PNG at 1× from
that saved Figma version and place them in the ignored
`.private/manufacturing/manual-imports/` directory, using the source IDs as
filenames. Before importing, verify their source version, complete sheet
contents, 2550 × 3300 dimensions, PNG CRC decoding, checksums, and measured
card positions. Then resume the pinned exporter, validate all 269 assets,
upload the remaining PNGs, and publish the complete private release. Verify
the live manifest and denied public access afterward. These historical recovery
instructions do not supersede the current active release; do not publish this
historical artwork over a newer verified release.

The existing three booster manifests and Conditions manifest must be reused
when rebuilding the review bundle against the complete release. A rerun
must not generate replacement random draws.

## Local commands

Use Node 24 and `npm ci` (including dev dependencies on the printer PC). The PDF
renderer, PNG decoder, and QR generator are local tools and are not imported by
the public website. `npm.cmd` avoids Windows PowerShell script-policy issues.

The normal refresh keeps all fifteen manufacturing products together through
`run-sync.ps1`. This selects 217 eligible card printings, all 51 fixed sheets, and
four ordinary/holo template assets (272 total). Conditions uses two nine-card
sheets; the final Coral Garden, Murky Water, Stinging Fortress, and Disruption pages each contain
eight actual cards. Starter Kit and accessory aliases reuse the same sheet assets.
A deliberate Dive Pack-only scope selects the three booster IDs (221 assets) and
excludes all fixed decks. A Reef-only scope remains available with
`--products reef-dive-pack` (95 card printings plus four template assets, 99 total).
Every scope retains the full catalog; it never narrows random draws to whichever
images are available. Any product missing required artwork stops before drawing.
Already-finished inventory can still be fulfilled without new card artwork.
The product scope participates in the source hash and release ID, so its cache
cannot collide with the full-catalog export. Omitting `--products` keeps the
existing full-export behavior. Comma-separated product IDs are supported.

Figma can keep its current version ID while accepting new edits. The exporter
therefore records the version and `lastModified` timestamp together. Default
release IDs include a hash of this snapshot. `--if-changed` validates both cutter
templates before skipping; cache reuse also requires the same snapshot and
source mappings. Historical cache folders without a snapshot marker are kept
intact and cannot be resumed under their old ID. Start a new release to export
them safely; existing published releases remain readable. The exporter checks
the snapshot and templates again after export and immediately before publication,
and stops if either changed.

```powershell
# Export privately for review; no publication or printing.
node --env-file=.private/manufacturing/sync.env scripts/manufacturing/sync-figma.mjs --products coral-garden,blue-water,darkness-shroud,open-ocean-hunt,murky-water,stinging-fortress,disruption,starter-kit,accessory-set,conditions-deck,dice-pack,reef-point-tokens,reef-dive-pack,deep-dive-pack,oceanic-dive-pack --batch-size 1 --concurrency 2

# Publish the reviewed scope at its exact saved version and release ID.
node --env-file=.private/manufacturing/sync.env scripts/manufacturing/sync-figma.mjs --products coral-garden,blue-water,darkness-shroud,open-ocean-hunt,murky-water,stinging-fortress,disruption,starter-kit,accessory-set,conditions-deck,dice-pack,reef-point-tokens,reef-dive-pack,deep-dive-pack,oceanic-dive-pack --version <reviewed-version> --release <reviewed-release-id> --publish
```

Review the new release before publishing. All included assets must be complete
and validated; `--allow-incomplete` is not a substitute for complete selected
pools. Publishing a later scope replaces the active release for new jobs;
include every product pool that should remain available. Existing jobs retain
their pinned release and saved draw. Publication does not retry blocked work;
explicitly retry a job without a saved manifest to adopt the new active release.

```powershell
# Read-only source audit; no Figma token needed.
node scripts/manufacturing/sync-figma.mjs --check

# Secrets belong in an ignored local environment file, not command arguments.
# sync.env: FIGMA_ACCESS_TOKEN and STORE_ADMIN_TOKEN.
node --env-file=.private/manufacturing/sync.env scripts/manufacturing/sync-figma.mjs --products coral-garden,blue-water,darkness-shroud,open-ocean-hunt,murky-water,stinging-fortress,disruption,starter-kit,accessory-set,conditions-deck,dice-pack,reef-point-tokens,reef-dive-pack,deep-dive-pack,oceanic-dive-pack --publish

# Subsequent runs only export/publish when the Figma version or mappings change.
node --env-file=.private/manufacturing/sync.env scripts/manufacturing/sync-figma.mjs --products coral-garden,blue-water,darkness-shroud,open-ocean-hunt,murky-water,stinging-fortress,disruption,starter-kit,accessory-set,conditions-deck,dice-pack,reef-point-tokens,reef-dive-pack,deep-dive-pack,oceanic-dive-pack --publish --if-changed

# Read-only readiness check, including the deployed database and private bucket.
node --env-file=.env.local --env-file=.private/manufacturing/agent.env scripts/manufacturing/doctor.mjs --online

# One production poll; can claim approved work when server printing is enabled.
node --env-file=.private/manufacturing/agent.env scripts/manufacturing/agent.mjs --config .private/manufacturing/printers.json --once

# Continuous outbound polling every 15 seconds while this PC is awake.
node --env-file=.private/manufacturing/agent.env scripts/manufacturing/agent.mjs --config .private/manufacturing/printers.json

# Optional Windows sign-in startup; installer refuses uncalibrated profiles.
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/manufacturing/install-startup-task.ps1

# Optional hourly Figma sync, after setting up sync.env and eligible source mappings.
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/manufacturing/install-sync-task.ps1

# Targeted integration checks and an offline PDF preview.
node --test src/lib/manufacturing/*.test.mjs
node scripts/manufacturing/preview.mjs
```

The startup installer registers a hidden task for the current user at sign-in.
It does not start it immediately or install an always-on service. The PC must
remain awake and signed in. To stop future runs, disable `SeaRealm Manufacturing
Agent` in Task Scheduler and stop the running agent, or turn the server printing
flag off. Never remove an uncertain print attempt to make the queue retry it.

The sync installer creates `SeaRealm Figma Print Artwork Sync`, an hourly local
job using the private `sync.env` and optional `figma-overrides.json`. It runs
while the user is signed in, preserves completed exports after interruptions,
and observes Figma's retry time after rate limits. Image export requests can
take up to five minutes; metadata requests retain a 90-second limit. To resume
an interrupted manual sync after Figma changes, pass `--version <saved-version>`
to continue the same version and reuse its verified exports. For slow batches,
add `--batch-size 1` through `--batch-size 10` (the direct CLI default is 10),
and `--concurrency 1` through `--concurrency 3` (the direct CLI default is 1).
Progress writes are serialized. A timed-out batch or server error allows other
pending batches to finish, but any failed batch prevents publication; rerun
the same version to retry only missing assets. Authentication and rate-limit
errors stop new batches immediately and preserve in-flight successes. These
options do not change the release or its saved cards. No recurring chat task or
Windows sync schedule has been installed yet. Publishing is independent of
printing: existing saved manifests keep their original artwork and booster draw.

### Separate recurring chat handoff

The workflow stores pre-downloaded artwork in the private Supabase bucket
and the local `.private/manufacturing/releases` cache. Each release is
versioned and immutable. Orders use those saved PNGs without calling Figma;
a separate private Git repository is not required for this workflow.

Run the recurring chat on this same Windows PC and local checkout. The private
credentials, overrides, and downloaded cache are ignored by Git, so they are
not available automatically in another worktree, clone, or cloud chat.

Use the following instructions when creating a separate recurring chat:

> In `C:\Users\jacob\Documents\SeaPals`, run
> `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/manufacturing/run-sync.ps1`.
> The script loads `FIGMA_ACCESS_TOKEN` and `STORE_ADMIN_TOKEN` from the ignored
> `.private/manufacturing/sync.env`; do not display or copy those secrets.
> It reads optional `.private/manufacturing/figma-overrides.json`, checks for
> changed Figma snapshots or source mappings, resumes verified local downloads,
> and publishes validated PNGs to the private artwork bucket. Keep the exact
> 11-card unfinished-artwork policy: finished prerelease cards remain eligible,
> mapped cards must pass validation, and any newly unmapped card outside that
> list must stop the sync rather than being excluded. Do not add
> `--allow-incomplete`. Keep printing and buyer-notification settings unchanged;
> do not dispatch orders or start the print agent. Observe Figma's retry time
> after rate limits. Report a newly published release or an actionable failure;
> stay quiet when nothing has changed.

The wrapper publishes the four-product scope above and defaults to one asset per
batch with 2 concurrent batches, following
timeouts on grouped deck-sheet requests during the initial export. It accepts `-BatchSize`
from 1 through 10 and `-Concurrency` from 1 through 3. To use one request group
at a time, append `-Concurrency 1`. These options change only request grouping;
they preserve the same release and cached exports.

The unchanged check compares the Figma file version, modification time, and
source mappings with the last successfully published release, after validating
both templates. Each changed snapshot exports the complete selected artwork
scope, even if only one card changed; it can therefore be a lengthy run.
Interrupted downloads resume only when all three provenance fields match.
This is snapshot-level caching, not a per-card change detector.

This handoff does not create a chat or install a schedule. Use either that
recurring chat or the Windows hourly sync task to avoid overlapping publishers.

## Unfinished artwork and release eligibility

The owner approved using finished artwork only while the following 11 cards
are unfinished. The exact list is recorded in
`scripts/manufacturing/figma-unfinished-printings.json`. These printings are
excluded from new booster draws only while they have no Figma source mapping.
The current configuration therefore exports 217 eligible printings and
270 mapped assets, including the complete Canon back page, 51 fixed
deck/Conditions sheets, and one private Epson ocean backdrop. The store/gallery catalog remains
228 printings. Finished prerelease
cards remain eligible, and collector numbers and printed set totals are unchanged.

| Printing | Card |
|---|---|
| deep-060 | Yeti Crab |
| deep-061 | Hatchetfish |
| deep-062 | Bloody-Belly Comb Jelly |
| ocean-064 | Chum Bucket |
| reef-094 | Horseshoe Crab |
| reef-096 | Yellow Tang |
| reef-097 | Bicolor Dottyback |
| reef-098 | Copperband Butterflyfish |
| reef-099 | Yellowwatchman Goby |
| reef-100 | Hermit Crab |
| reef-101 | Sea Cucumber |

Regular Great White (`reef-017`) follows the gallery mapping to the `great-white`
component `241:1124`, verified by `17/102`. Its holo instance `4132:62194`
(`reef-002`) inherits that artwork and displays `2/102`. No separate Great
White manufacturing override is needed. Historical release manifests and caches
retain their original source references.

The `Holo Rare — Production` page (`3961:6979`) now contains 35 linked
regular-card instances: 15 Reef, 15 Deep, and 5 Oceanic. Great White is a direct
instance; the other 34 retain their original component-wrapper export IDs.
Each holo printing inherits regular artwork and displays its holo number.
Update `scripts/manufacturing/figma-holo-sources.json` if an export node is
replaced. Edit artwork and layout on the regular component so the holo printing
inherits the changes; keep the holo instance attached. Existing exported
releases remain snapshots and require a fresh artwork sync to include these changes.

Southern Flounder (`reef-068`) maps to Figma's `winter-flounder` component
`193:27`, verified by `68/102`. Sea Fan (`reef-095`) maps to `92:310`, verified
by `95/102`. These name differences do not change the catalog.

Provide an overrides JSON object such as `{ "deep-060": "1234:5678" }` and pass
`--overrides <file>`, or put it in `.private/manufacturing/figma-overrides.json`
for the hourly sync. Once a listed card has a mapping, it automatically returns
to the next release's pool after its export passes validation. Adding artwork
in Figma alone does not discover its node ID: update the gallery mapping or
the private overrides. The correct collector number and full-resolution image
are still required; a mapped card that fails export or validation stops the sync.

The source-map audit (`--check`) and each release manifest record the specific
unfinished printings excluded from that release. Any newly missing card outside
the approved list stays in the pool and blocks the default sync. Missing assets
are never replaced with public previews. With explicit `--allow-incomplete`,
available artwork can still be published for fixed decks and ready orders; any
booster set missing eligible artwork is held before its first draw. Once the
needed artwork is published, explicitly retry preparation to use that release.
Already saved draws retain their original artwork and contents. The default
export mode requires complete mappings for every eligible printing.

## Operational behavior

- Live paid transitions create one manufacturing record awaiting staff dispatch. Neither checkout-page
  visits nor repeated Stripe events create additional prints. Old orders can
  be added to the workshop by UUID if still eligible, then explicitly sent.
- Three Dive Pack recipes use 5 common + 3 uncommon + 1 premium, with a 25%
  independent holo replacement chance, strictly within their set. Prerelease
  printings remain eligible. The first saved draw is never rerolled.
- All seven fixed decks use their full Figma Letter PNG frames, including
  reference inserts. Starter Kit expands to Coral Garden + Drop Off + the
  18-card Conditions Deck, seven dice, and 15 tokens. Accessories Kit includes
  Conditions, dice, and tokens. Standalone prepared accessory SKUs are supported.
  Existing packaging supplies are checked during packing; this integration
  does not generate new box/wrapper artwork or carrier labels.
- New releases use the December 10 V12 shared templates: upright native Epson
  cards centered in the measured grid, plus the complete Canon rear master
  with its white gutters. Standard and holo replenishment share the same pair;
  randomized packs retain named finished-holo pull instructions. Existing
  V1-V10 jobs retain their original layouts and assets. See
  `manufacturing-workflow.md` for the measured references and margin labels.
  No automatic duplexing or separate alignment print is used.
- Work tickets, fronts, and backs have separate durable attempt states. The
  Canon ticket defaults to the same stock/tray as backs; configure a dedicated
  plain-paper bin in its profile if desired. Sumatra submits exact-size PDFs
  with arguments passed directly, without constructing a shell command.
- A two-minute database lease prevents simultaneous claims. Before every
  physical submission, the agent records intent locally and reserves it in
  the database. Payment, refund, dispute, and fulfillment eligibility is checked
  again under an order lock. Orders on hold never begin another submission.
- An interrupted `submitting` attempt becomes `needs_review`; it is never
  automatically printed again. Check the printer queue and paper, then use
  **Page printed · Continue** or **Reprint this side** with a reason. Reprints reuse the same art and
  draw; front reprints reset their holo checkboxes and both types reset assembly/QC.
  Already submitted pages may still finish after a hold or refund.
- A submission acknowledgement is not proof of physical output. Staff confirms
  glue/drying/cutting, accessory picking, QC, and packing. Finished holo pulls
  are shown as named packing instructions; they need no separate confirmation.
  Older sticker-mode jobs keep their required sticker confirmations.
- Agent acknowledgements tolerate unrelated staff finishing updates without
  retrying a physical print. Holds, reprints, conflicting print attempts, and
  lost leases still stop submission. Run `supabase/manufacturing-batch-print.sql`
  after the receiving schema to retain the buyer's in-production milestone
  when staff confirms gluing instead of individual printed pages.
- The QR contains only `/admin/manufacturing?order=<UUID>`. Staff must sign in;
  scanning itself cannot change progress. A copied QR reveals no print image,
  device credential, buyer contact information, or booster contents.
- Confirmed printing and QC enqueue production/packing emails transactionally.
  Shipment and pickup readiness follow the existing Orders & shipping controls.
  The existing five-minute Worker cron drains this outbox. Emails contain no
  booster spoilers and skip obsolete milestones and refunded/held/test orders.
- One stable Resend idempotency key and frozen payload are used per milestone.
  Ambiguous sends older than 23 hours move to review before Resend's 24-hour
  deduplication window ends. Review the provider's delivery history before any
  manual resend. Their status is visible in the staff order detail.
- PNG masters, PDFs, journals, and device credentials remain in ignored
  `.private/manufacturing` locally. Supabase objects are private; the migration
  also denies ordinary authenticated/public access through restrictive policies.
  Only the authenticated server/agent path can return full-resolution bytes.

## Main implementation files

### Epson full-page PNG placement (October 20)

The tuned Figma template was tested through the Windows PNG print dialog using
**Full page**, **Fill page**, **Normal** margins, Letter portrait, and borderless
printing. Sumatra's `noscale` mode instead anchors the nominal Letter PDF at the
upper-left of the driver's larger borderless canvas. This changes card positions
even when the canonical PDF exactly matches Figma.

For that calibrated Epson route, add the following property to `fronts` in the
private printer config. Keep its print settings
`noscale,simplex,color,paper=letter`:

```json
"pagePlacement": {
  "mode": "fill-driver-page",
  "expectedDevice": {
    "rasterDpiX": 720, "rasterDpiY": 720,
    "physicalWidth": 6284, "physicalHeight": 8020,
    "offsetX": 0, "offsetY": 0,
    "printableWidth": 6284, "printableHeight": 8020
  }
}
```

These values are specific to the measured ET-8550 user profile; do not copy them
to another printer. For the enlarged transport PDF, the helper emits numeric
`paperkind=1` to force Letter; Epson's paper name does not match Sumatra's literal
`paper=letter` lookup and the transport page cannot auto-detect nominal Letter.
The helper reads the current driver's capabilities without
printing, rejects a mismatch, and creates a private `printer-ready` PDF alongside
the canonical file. It centers and uniformly scales the complete Letter page to
cover the 628.4 × 802 point borderless canvas (scale 1.0267973856, vertical crop
5.6117647059 points per edge). Figma geometry, card selection, and the source PDF
stay unchanged. This Epson profile does not affect Canon backs or work tickets.

All pending placements are checked before the first submission, and Epson is
checked again immediately before its page is sent. Local test validation also
performs this read-only preflight and reports the prepared file. A successful
software check is not proof of physical cutting alignment; confirm the next
operator-requested sheet before cutting a batch. No print is required to inspect
the generated files. Restart the local helper after changing its code or config.

### Canon backs matching the Windows Photos PNG dialog (October 31)

The verified manual rear-sheet print uses `Canon MF750C II Series UFR II`,
Letter portrait, **Full page**, **Normal** margins, and **Fill page**. Its WPF/XPS
imageable area has 5 mm margins. The same queue's effective GDI user profile
reports a full Letter page with zero hardware offsets, so sending the canonical
PDF at 100% makes the backs larger and the bottom row lower than the manual PNG.
Matching Figma and PDF pixels alone does not establish matching paper placement.

For this measured Canon profile, add the following property to `backs` in the
private printer config. Keep `noscale,simplex,color,paper=letter`:

```json
"pagePlacement": {
  "mode": "fill-imageable-area",
  "expectedDevice": {
    "rasterDpiX": 1200, "rasterDpiY": 1200,
    "physicalWidth": 10200, "physicalHeight": 13200,
    "offsetX": 0, "offsetY": 0,
    "printableWidth": 10200, "printableHeight": 13200
  },
  "expectedImageableArea": {
    "unit": "dip96",
    "pageWidth": 816, "pageHeight": 1056,
    "originX": 18.897637795275593,
    "originY": 18.897637795275593,
    "width": 778.2047244094489,
    "height": 1018.2047244094489
  }
}
```

These measurements are specific to this printer and user profile. The helper
reads GDI capabilities and the WPF imageable area for an in-memory
Letter/portrait/color/simplex ticket, without changing saved printer preferences.
It checks both against the profile before submission and rejects changed bounds
or resolution. The WPF ticket describes the queried layout; Sumatra's existing
GDI settings still control the actual print submission.

The derived PDF remains Letter. It uniformly scales the canonical page to
96.4209019%, centers it at 3.863636 mm right and 5 mm down, and clips to the
5 mm imageable margins. This reproduces Photos' **Fill page** behavior rather
than stretching the cards or applying an arbitrary vertical shift. The measured
Photos preview's 36 card edges match this transform within 1.36 screenshot
pixels; the original 100% placement differs by up to 7.76 pixels.

Only rear-page transport PDFs receive this adjustment, including separate holo
batches routed through `backs`. Figma exports, canonical PDFs, stored manifests,
Epson fronts, and work tickets retain their existing behavior. Existing source
files stay available for a deliberate reprint; enabling the profile does not
reprint completed pages. The private `printer-ready` PDF and placement sidecar
record the source hash, measured bounds, and transform. No mid-batch paper
confirmation is introduced. Software and preview checks do not replace physical
confirmation on the next operator-requested print.

### Separate holographic replenishment batches

Use the current shared templates to replenish finished loose holo cards. Older
pinned V5-V7 releases retain their dedicated holo templates. This
local command generates private PDFs only; it does not send a print job or
create an order, product receipt, or buyer notification. Choose the exact holo
printing IDs and quantities from the active private release catalog. Finished
prerelease holo artwork is allowed. Ordinary Dive Packs keep their named
"Pull finished holo" placeholders.

```powershell
node scripts/manufacturing/holo-batch.mjs --release .private/manufacturing/releases/<release-id>/release.json --cards deep-001:9,deep-002:3 --output-dir .private/manufacturing/holo-batches/<new-batch-name>
```

The release must include V5 ordinary and holo masters. The new output directory
contains `batch.json` with saved card choices, template geometry and checksums,
plus `holo-001-fronts.pdf`, `holo-001-backs.pdf`, and subsequent sheet pairs.
Cards fill cells in reading order; a partial final sheet leaves unused front
cells empty and keeps the complete rear master. The command accepts at most
900 cards per batch and refuses to overwrite an existing batch directory.
Review the PDFs, then print fronts on the Epson and their paired backs on the
Canon using the calibrated profiles. Keep the original private batch for any
reprints so the cards and geometry remain pinned. Loose holo replenishment is
not finished product inventory; only packaged products received by barcode add
to sellable stock.

### File index

- `supabase/manufacturing.sql`: intake, leases, immutable manifests, atomic state,
  private access, and buyer outbox.
- `supabase/manufacturing-inventory.sql`: finished goods, reservations, movement
  ledger, independent stock builds, and atomic receipt/consumption hooks.
- `supabase/manufacturing-dispatch.sql`: per-job staff approval and print gates.
- `supabase/manufacturing-stock-dispatch.sql`: one-step stock order creation and print approval.
- `src/lib/manufacturing/`: recipes, generation, workflow, integration, storage,
  notifications, and tests.
- `/api/admin/manufacturing`: staff checklist and private release publishing.
- `/api/manufacturing/agent`: device claim, heartbeat, reserved attempts, and assets.
- `/admin/manufacturing`: QR destination and workshop dashboard.
- `scripts/manufacturing/`: Figma export, PDF rendering, local printer agent,
  startup scripts, readiness check, and offline preview.

Primary references: [Figma versioned exports](https://developers.figma.com/docs/rest-api/file-endpoints/),
[Supabase private buckets](https://supabase.com/docs/guides/storage/buckets/fundamentals),
[SumatraPDF print arguments](https://www.sumatrapdfreader.org/docs/Command-line-arguments),
and [Resend idempotency](https://resend.com/docs/dashboard/emails/idempotency-keys).
