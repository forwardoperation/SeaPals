# SeaRealm card manufacturing workflow

Use one immutable manufacturing manifest per order. Generate each booster once,
print its fronts on the Epson and its backs on the Canon, and match the two
sheets before gluing. New booster manifests print a pull instruction in each
holo slot with the card name and collector/set number. Insert the matching
finished holo card instead of making it on this sheet. Older saved manifests
retain their original holo artwork and sticker confirmations.

This document records the agreed workflow. Paid-order intake, private versioned
artwork synchronization, PDF/QR rendering, the Windows printer agent, staff
screen, and buyer notifications are now implemented. Production activation is
enabled for staff-approved Reef, Deep, and Oceanic boosters. The combined
private release passed export, final QA, and live verification on October 20,
2026. Finished prerelease cards remain eligible, including 54 each in Deep and
Oceanic; the eleven unfinished printings remain excluded. Fixed-deck artwork
is outside this release. See [the integration setup guide](manufacturing-setup.md) for verified activation
status, artwork eligibility, deployment steps, and commands.

## Confirmed production rules

### Printing promo codes

For a standalone page, sign in to **Admin → Manufacturing**. Under **Starter
Kit promo sheets**, choose **Print a new six-code sheet**. The Epson helper
prints one Letter page with six distinct single-use codes and a sheet ID.
This works without a customer order. Under **Recent manual sheets**, match
the sheet ID to the paper to see its status. The codes work in the store's
configured payment mode.

If the printer jams or its result is uncertain, inspect the output. Choose
**Reprint this sheet** for a replacement with the same codes, or **Confirm
sheet printed** if the entire sheet is present and legible. The 30-day
redemption period begins when the helper reports successful submission or
staff confirms an uncertain print. A reprint keeps that original date.

### Automatic inserts

Successful payment queues one Epson sheet of six unique codes per purchased
Starter Kit, including kits fulfilled from stock and preorders. The sheets
print independently of workshop card jobs. Pack one sheet with each kit.

The private artwork sync imports `free-dive-pack-promo` (Promos frame
`4739:19175`) and verifies its six-pack offer, checkout instructions and code field.
Each coupon occupies a slot on
the existing `die-cut-front-epson-template` (Page_Templates frame
`4311:139557`). The helper sends one Letter PDF per order. Each page identifies
its order and product. Under **Admin → Orders**, open the order to check the
sheet count and printer status. Inspect the output if a submission needs review.
Staff can confirm it or reprint the same sheets with their original codes.

Use one printed code at checkout with a Starter Kit to receive six free
Reef Dive Packs for the order. Automatic insert codes activate when staff first
mark the order shipped, ready for pickup, or picked up. They are valid for 30 days. Bonus packs appear on
the paid order as a separate zero-price line and use the same Reef stock as
purchased packs.

### Promo printer setup

To activate, apply `supabase/store-reef-promos.sql` followed by
`supabase/store-reef-promo-prints.sql` to the store with the existing workshop
migrations. Deploy the updated Worker, run the normal private artwork sync
and publish the `reef-dive-promo-v3` release, then restart the updated workshop
printer helper. Orders paid after the queue migration wait for the helper and
artwork. Existing paid orders are not backfilled. The normal helper polls both
queues. For a dedicated Epson station, run the existing helper with
`--promo-only` and the configured printer profile. The promo queue follows
`MANUFACTURING_ENABLED` by default. Set `STORE_PROMO_PRINTING_ENABLED` to
`true` or `false` to control it independently. To print sheets on a store using
Stripe test keys, set `MANUFACTURING_ALLOW_TEST_ORDERS=true` in that test environment.

### Card production

- Each booster contains five commons, three uncommons, and one rare slot.
- A pack uses only printings in its own Reef, Deep, or Oceanic set list. There
  is no shared pool of action cards across sets.
- The initial configuration upgrades the rare slot to Holo Rare with 25%
  probability. This replaces the rare; a pack always has nine cards. It is an
  independent probability, not a guarantee of one holo in four packs.
- Choose uniformly within a rarity, without repeating an underlying card in
  the same pack. Choose the premium first so Deep cards with both uncommon and
  holo printings cannot appear twice.
- Finished prerelease cards remain eligible. Preserve the printed prerelease stamp in
  the source artwork. Public gallery visibility does not determine eligibility.
- The owner approved excluding exactly eleven unfinished printings from new
  booster releases while their artwork is unmapped. The explicit list is in
  `scripts/manufacturing/figma-unfinished-printings.json`. A mapped printing
  must pass normal export validation before returning to a new release;
  newly missing artwork outside the list blocks sync. Existing saved packs
  retain their cards and pinned release.
- Temporary artwork holds are listed in
  `scripts/manufacturing/booster-artwork-exclusions.json` and saved in each
  release as `excludedBoosterArtwork`. They affect new Dive Pack draws only;
  the full catalog and PNGs remain available for fixed decks, manual holo
  replenishment, and saved-job reprints. The current holds cover Green Sea
  Turtle, Giant Clam, and Leather Starfish. Both Giant Triton printings return
  to new Dive Pack draws with the reviewed replacement artwork release. Remove
  a printing from this list only after its replacement artwork is reviewed,
  then publish a new release. Refreshing or remapping Figma artwork does not
  automatically clear a hold. Deploy the exclusion-aware Worker before the
  first release that uses this field; the printer helper needs no restart.
- Epson fronts use thin photo paper in the standard tray. Canon backs use
  separate sheets. The two sheets are glued together; this is not duplex
  printing and the same sheet does not pass through both printers.
- Starter Kits prepared with `starter-kit-flyers-v1` include one **How to play**
  flyer and one **Store promotion** flyer per kit being manufactured. Each kit
  has 18 Epson pages and 16 Canon pages: 16 paired card sheets and two
  single-sided Epson flyers. Quantities picked from finished inventory do not
  create another print run. The flyers are complete native Letter exports from
  Figma's Promos page (`4556:17027` and `4561:85207`), stored privately with the
  artwork release. They fit inside physical Letter with quarter-inch margins;
  the calibrated card-page placement stays unchanged.
  Each flyer has its own preview and Epson reprint control, with no Canon,
  glue, or cut step. Flyers must be submitted before quality check and packing.
  Releases and saved manifests without this recipe keep their original pages.
  Future private Figma syncs include both flyer sources for Starter Kits.
- Stock builds print their full pinned stock number vertically in the wider
  side margin of the first logical sheet, on both its Epson front and matching
  Canon back. Later sheets and customer orders receive no stock label. The
  label stays within the middle margin, clear of cards, cutting grids, and
  staple marks; older layouts without a provably safe saved margin omit it.
  Reprinting the first sheet keeps its label; selecting a later sheet does not
  make it a new first sheet. This adds no ticket or page and does not change
  saved card contents, artwork geometry, or printer placement settings.
- New booster jobs pull already finished holo cards. The holo slot prints a
  disposable instruction; no holo artwork is printed there. The workshop shows
  a named packing instruction without a separate pull-confirmation button.
  Quality check does not require recording individual finished-holo pulls.
  This applies to existing pull-finished jobs without changing their saved
  cards or event history. Saved sticker jobs retain required sticker confirmations.

## Source artwork and sheet geometry

Current V11 releases apply the final November 13 front adjustment. The Epson
grid starts at (55, 77.83999633789062), size 2330 x 3170. All nine card positions
and the Conditions insets move exactly 10 pixels up from V10, preserving their
sizes and horizontal positions. The water starts at (53, 66). The empty parent
grid `4311:139557` is validated; the native 2550 x 3300 PNG still exports only
background instance `4317:8435` with its water and staple marks.

The Canon geometry and native rear PNG are unchanged: parent `4311:139076`,
grid (158, 86), size 2310 x 3170. Only the front PNG changes in this release.
Card artwork, fixed sheets, flyers, labels, and printer transport remain intact.
New jobs use V11 after activation; saved V1-V10 jobs and reprints retain their
original geometry and release.

### Historical V10 geometry (November 13)

V10 releases use the shared Page_Templates pair measured on November 13,
2026. Front parent `4311:139557` uses the saved positions of its original nine
calibration rectangles, sized 738.5999755859375 x 1034.4000244140625. The grid
can now be empty; the sync checks its derived centers against the saved positions
and still rejects partial or unexpected guides. Its grid starts at (55, 87.83999633789062), size 2330 x 3170.
Only full-page background instance `4317:8435` is exported, so the printed page
includes water and right-side staple marks without the white guide rectangles.

The Canon source remains the whole frame `4311:139076`. Its grid starts at
(158, 86), size 2310 x 3170, with 738.5999755859375 x 1034.0400390625 backs.
The native PNG includes its white gutters, staple marks, top bar, and registration
line. Both exports are 2550 x 3300. Standard cards and separate holo batches use
the same pair. Conditions keeps its reviewed native insets translated to the
new front grid. Other card artwork, fixed-sheet crops, and flyers are retained.

V10 preserves set/deck and page labels in the white side margin, with the stock
number on the first stock sheet. Flyers stay unmarked. The preview and PDF use
the same geometry, and printer placement settings do not change. New jobs use
V10 after release activation; existing jobs and reprints keep their saved version.

### Historical V9 geometry (November 11)

V9 releases use the shared Page_Templates pair measured on November 11,
2026. Both are full native 2550 x 3300 PNGs for Letter at 300 DPI:

| Use | Source frame | Grid origin (Figma pixels) |
|---|---|---|
| Epson fronts, standard and separate holo batches | `4311:139557` | (85, 62.84000015258789) |
| Canon backs, standard and separate holo batches | `4311:139076` | (146.39999389648438, 85.83999633789062) |

Each grid is 2330 x 3170 with nine centered cards. The front is the empty water
page; the Canon PNG contains the nine backs and all approved white gutters,
staple marks, and top bar. The front water begins at (83, 61). Fixed deck cards
and Conditions insets follow the new grid without changing their source crops
or dimensions. New jobs adopt V9 after release activation; saved jobs and
reprints retain their pinned artwork and geometry.

V9 card pages show the deck or Dive Pack set plus Page N of N in their white
side margin on both printers. Repeated copies have a copy number. Starter Kit
labels identify each component deck separately, and the first stock sheet also
keeps the full stock number. Separate holo batches show their set(s) and page
count. Previews use the same placement as PDFs. Labels stay clear of artwork,
cutting grids, and staple marks; any label without enough safe space is skipped.
Flyers stay unmarked. These labels do not add pages or change printer alignment.

### Historical V7 geometry (October 28)

V7 releases use the Page_Templates adjusted on October 28, 2026. All four
masters are 2550 x 3300 pixels for Letter at 300 DPI:

| Use | Epson front frame | Canon rear frame |
|---|---|---|
| Ordinary cards and randomized Dive Packs | `4290:38532` | `4244:451219` |
| Separate holo replenishment batches | `4311:139557` | `4311:139076` |

The ordinary Epson grid is at (145, 65.6436); the holo grid is at
(95, 65.6436). Each empty 2330 x 3170 grid has three equal columns and rows.
Native 738.5952 x 1034.0333 cards are centered in those cells with zero rotation.
The front background is exported from its full-page component instance so
water, registration strips, and any holo-only staple labels stay together.
Fixed deck cards retain their original source crops on the ordinary grid.

Each Canon rear is the complete native page, including nine backs, their
white gutters, and any holographic-only registration/staple marks. It is
embedded once at full Letter size, without cropping, reflection, or an extra
background. The ordinary rear grid is at (65, 85.8400); the holo rear grid is
at (110, 85.8400). Keep the front/back pair for its intended production type.

V7 releases save `figma-cutter-nine-up-v7`, all four private template assets,
and exact geometry. The sync checks the pinned grids and background structure
before exporting. Changed geometry requires an explicit layout update. A holo
draw does not switch the whole Dive Pack to the holo template: it still prints
its named finished-holo pull instruction on the ordinary sheet. Holo masters
are used only for a separate replenishment batch; see the setup guide for the
private PDF-generation command. These batches do not add finished products to
inventory. Packaged products are received by barcode after quality control.

Existing saved manifests keep their original version and private release.
V5 retains the original October 26 grids; V6 retains its later ordinary-front
shift to x150 and the original holo/rear positions. Both remain reproducible.
V4 retains the October 19 positions, 0.35 degree front rotation, and complete
rear water-and-logo page. V3 retains the October 14 ocean layers and upright
grid; V2 retains the same upright positions without ocean. Their rear artwork
uses the transparent logo crop from `3758:338124`. V1 retains its original
scaling/reflection. Reprinting a saved job does not change its cards or apply
new printer tuning. Create a new stock build to use updated templates. No
separate alignment print is required, and the printer profiles stay unchanged.

### Original artwork sources and legacy saved jobs

Figma remains the artwork source:
[SeaRealm design file](https://www.figma.com/design/xeol2YE0jCE0N5vAD6tjzx).
The local set list supplies explicit set membership, rarity, and collector
numbers. A printing is identified by set and collector number, because a single
card can have both ordinary and holo artwork.

The inspected [Coral Garden sheet](https://www.figma.com/design/xeol2YE0jCE0N5vAD6tjzx?node-id=2311-519240)
exports PNG at 2550 x 3300 pixels. Its 3 x 3 grid starts at (195, 138) and uses
720 x 1008 pixel slots. At the intended 8.5 x 11 inch size, this corresponds to
300 pixels per inch and nominal 2.4 x 3.36 inch card slots. These are measured
layout dimensions, not a claim about the printer's current scaling settings.

The original [Canon laser back sheet](https://www.figma.com/design/xeol2YE0jCE0N5vAD6tjzx?node-id=3758-338124)
also exports PNG at 2550 x 3300, but its grid starts at (150, 75) and uses
750 x 1050 slots. Legacy saved jobs scale the complete back image to 96%
and centers it on the letter page. Its translation is (51, 66) pixels:

- Left edge: `150 * 0.96 + 51 = 195`.
- Top edge: `75 * 0.96 + 66 = 138`.
- Card size: `750 * 0.96 = 720`; `1050 * 0.96 = 1008`.

These calculations describe the original layout only. They remain available
for previously saved jobs and are not added to the new cutting template.
Always print the generated Letter PDF at actual size. Legacy fixed-sheet backs
use their original saved Figma card positions, including Conditions' gaps.

Verified Windows queue names:

| Role | Queue | Sheets per booster |
|---|---|---:|
| Fronts | `ET-8550 Series(Network)` | 1 |
| Backs | `Canon MF750C II Series UFR II` | 1 |

Windows identifies the installed Epson as an ET-8550. Do not select the Canon
fax queue or the alternate Epson WSD queue automatically. The work ticket needs
its own document/media profile so it does not unexpectedly consume card stock.

## Operator workflow and holo finishing

1. Open an order or stock build, review stock versus quantities to make, and
   click **Send to printers**. Both printers receive independently tracked jobs with the same order,
   pack, and sheet-pair identifiers. All pages for the order must pass artwork
   preflight before the first printer receives a job.
2. The helper sends the full requested batch without page-by-page paper checks.
   Acceptance by a print spooler is not confirmation of usable output. Use the
   per-side reprint controls for blank or damaged pages; only actual interrupted
   attempts require review before resuming.
3. Match the identified pair, glue the sheets, and confirm gluing.
4. Cut the assembled sheet and confirm cutting.
5. Include the listed finished holo card in its matching pack and discard its
   printed instruction slot. No separate pull confirmation is required. Older
   sticker-mode jobs still require sticker-application confirmations.
6. Quality check requires both prints, gluing, cutting, accessories, and stock
   picks; legacy sticker-mode jobs also require every sticker confirmation.
   Check card count, finish, alignment, print quality, and adhesion; allow the
   materials the drying/curing time their actual process requires.
7. Pack only after quality check. Shipping and pickup follow the store's
   existing fulfillment rules.

The generated booster layout places five commons in slots 1-5, three uncommons
in slots 6-8, and the rare/holo in slot 9 (row 3, column 3). On the work ticket,
show each holo's name, printing number, pack ID, and sheet position as a
packing reference. Finished-holo pulls do not require individual confirmation. Never draw the checklist or production QR over card art.
Randomize the physical pack's presentation during assembly if desired; the
saved sheet layout exists to make manufacturing easy.

For an order with 12 packs, the work ticket lists 12 Epson sheets and 12 Canon
sheets. It lists the exact number of finished holo cards to pull, not an estimate
of three. Each pack has either zero or one required holo.

Both sides have `queued`, `submitting`, `submitted`, `needs_review`, and
`confirmed` states. Record `submitting` durably before invoking the printer.
If a crash makes the result uncertain, inspect the spooler/output and mark the
attempt for review. Never retry an ambiguous submission automatically.

An operator-requested reprint always keeps the original pack and artwork
release. A front reprint clears that sheet's holo confirmations. A back reprint
preserves the existing fronts' holo confirmations. Either reprint clears the
sheet's glue/cut completion and the order's quality-check/packing completion.
If damaged assembly also requires replacement fronts, request a front reprint
explicitly. Reprint events require a reason and remain in the event history.

## Receiving packaged inventory

Printing and marking a stock build packed never increase inventory. Open the
stock build's **Receive packaged products** panel, scan each good packaged
product once, review the counts, and attest that those products passed quality
check. Click **Receive N products** to post that count to finished stock.
Unmapped codes can be linked to a product using the actual packaging barcode.

Product barcodes identify a SKU, not a physical unit: scanning the same pack
twice cannot be detected automatically. Remove accidental scans before posting.
A saved receipt ID makes connection retries safe, and the database caps total
receipts at the planned quantity. Keep an uncertain receipt and use its retry
button; do not recreate it in another tab. Partial receipts leave damaged or
unfinished units outstanding. Reprinting keeps the saved cards and never credits
additional stock; after a fully received batch, use a stock adjustment and a new
replacement build for later damage. Customer-order packing still consumes its
reserved inventory and cannot be received as available stock.

Each receipt independently confirms the scanned products were packaged and
checked, so successful products can be received before the whole batch is done.
Wait for an active printer attempt to finish before receiving. Resolve queued
or uncertain pages before receiving the last units. Existing received stock is
preserved when the receiving migration is applied.

## Local tools implemented

`src/lib/manufacturing/boosters.mjs` validates the printing pools and selects
packs using cryptographic randomness. `printPlan.mjs` records the layout,
printer routes, paired sheets, artwork release, and holo checklist.
`workflow.mjs` validates physical operations and enforces the finishing gates.
`scripts/manufacturing/orders.mjs` saves manifests and events locally.

Audit the current catalog:

```powershell
node scripts/manufacturing/orders.mjs audit
```

Create the demonstration order, then inspect it:

```powershell
node scripts/manufacturing/orders.mjs create --request scripts/manufacturing/example-order.json --release demo-artwork-v1
node scripts/manufacturing/orders.mjs status --order-id demo-two-printer-workflow
```

These commands select and save contents; they do not render or print. Running
`create` again for the same order returns its existing contents, even if the
catalog or proposed artwork release changed. Changing the items under the same
order ID is rejected. A file lock prevents simultaneous generation or updates.
An abandoned lock requires inspection before removal; deleting an order to
reroll its contents is not a recovery procedure.

Files live in `.private/manufacturing/orders/<orderId>/order.json`, which is
ignored by Git and is outside the site's public assets. Keep secure backups;
hashes detect accidental changes but are not access control or encryption.

An event JSON file has an ID, type, actor, role, expected revision, and any
required sheet/side/holo fields. For example, an operator confirming a
previously submitted front sheet:

```json
{
  "id": "scan-unique-id",
  "type": "confirm_printed",
  "actor": "maker",
  "role": "operator",
  "expectedRevision": 2,
  "sheetId": "DEMO-001-001",
  "side": "fronts"
}
```

```powershell
node scripts/manufacturing/orders.mjs event --order-id demo-two-printer-workflow --event .private/manufacturing/event.json
node --test src/lib/manufacturing/manufacturing.test.mjs
```

Duplicate event IDs with identical payloads are idempotent. Reusing an ID for
different work is rejected, as are stale revisions. These local helpers trust
the local operator. The HTTP handlers derive the role and actor from
authentication, never from a submitted JSON claim.

`printer-config.example.json` records the discovered queues and starts with
`calibrationConfirmed: false`. It is a configuration contract for the upcoming
print agent; no automatic submission command is installed by this change.

## Integrated production system

The paid-order trigger, private artwork publishing, exact-size PDF renderer,
Windows agent, authenticated QR screen, and buyer outbox are implemented in this
workspace. Fixed decks, Starter Kit, Conditions, dice, and tokens have explicit
recipes. The HTTP handlers derive roles from their authentication credentials.

Staff-approved printing is enabled. Test-order intake and buyer manufacturing
notifications remain disabled. Follow [manufacturing-setup.md](manufacturing-setup.md)
for the active artwork scope, approved unfinished-artwork policy, deployment,
credentials, printer profiles, and recovery steps. The production database
migration was applied and verified on October 5, 2026. The separate alignment
check print was skipped at the owner's request.

## References

- [Figma named-version webhook](https://developers.figma.com/docs/rest-api/webhooks-events/)
- [Figma versioned image exports](https://developers.figma.com/docs/rest-api/file-endpoints/)
- [Cloudflare R2 public access controls](https://developers.cloudflare.com/r2/buckets/public-buckets/)
- [SumatraPDF print commands](https://www.sumatrapdfreader.org/docs/Command-line-arguments)
