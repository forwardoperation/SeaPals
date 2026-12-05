# SeaRealm for iPhone and iPad

First standalone preview, built with Capacitor and Vite around the existing SeaRealm simulator. The iOS project bundles the game and artwork and does not load searealm.com. Website and app share the same rules, opponent, cards, and lesson components.

## Included

- A Home screen with a local Ranked ladder, Casual play, and five guided lessons.
- All 206 canonical card images bundled for offline play.
- Local match checkpoints, lesson progress, settings, and a card collection.
- The Coral Garden starter collection, one welcome pack, and one discovery pack per newly completed lesson. Each pack contains three distinct cards and guarantees an unowned card when possible. Replaying a lesson cannot award another copy of its reward.
- A collection browser, card inspection, pack reveal, reduced-motion preference, and reading-speed setting.
- An iPhone/iPad Xcode project, app icon, launch artwork, and required-reason privacy declaration for Preferences.

Progress is local to the device. The digital Shop accepts credits earned by playing. Every match win awards 20 credits. One-time challenges award 30 for completing a guided lesson, 60 for finishing three matches, and 100 for winning three Ranked matches. The Shop applies rewards to existing progress. Discovery packs cost 40 credits and individual cards cost 20–60. Purchased packs appear in Collect, and purchased cards are available in the deck editor.

## Lobby and navigation

Home opens on Ranked the first time and remembers your last mode. Its counters open Card Dex, Collect, and Shop. Home, Decks, Card Dex, Shop, and Profile share the same bottom bar on every screen. The menu button on Profile opens Inbox, Settings, and the Rulebook.

### Player accounts and friends

The hosted app opens sign-in at `/app/account`, within its installed web app scope, and returns to Profile after the account is verified. It reuses the site's Google and email sign-in and family approval. Players choose a display name and exchange friend codes. Requests require acceptance. The native offline build opens the online account in the browser. Decks, collection, and match progress stay on the device.

Apply [the player schema](../../supabase/players-social.sql) to the site's Supabase project when releasing this feature. The account routes use the website's existing Supabase and account-approval configuration. Matches currently use the computer opponent.

**Ranked** is a local ladder against the computer. A win earns 10 points and a loss costs 5, with a minimum of zero. **Casual** offers practice. Tap **Play** in either mode to open **Choose Your Deck**. Swipe or use the arrows to browse seven decks and their Offense, Defense, Economy, Consistency, and Tempo bars. Confirm your deck, choose the computer’s deck, then tap **Play Match**. **Resume match** restores the saved game with its original decks. Match setup offers a separate casual game with difficulty and victory target controls.

**Learn** opens the next guided lesson. **Decks → Create custom deck** opens a card library with owned/all, type, set, and rarity filters. Sort by rarity, name, or collector number. Tap a card to add or remove a quantity. Saving opens that deck in the lobby. Swipe through all saved decks or tap **My decks** to select one by name. A draft shows its outstanding rule and an **Edit draft** action. A legal 60-card deck using owned copies can start a match. A saved match retains the deck list it started with. Existing workshop drafts are imported into Decks.

### Pokémon TCG Live flow audit

| Documented behavior in Live | SeaRealm implementation |
| --- | --- |
| Players can set a valid deck as active. [Pokémon Support on active decks](https://support.pokemon.com/hc/en-us/articles/51315704243476-Why-can-t-I-use-my-card-or-deck-in-Pok%C3%A9mon-TCG-Live) | The Play picker and Decks tab share the player’s active deck. The computer’s selection is remembered separately. |
| Learn opens replayable, individually selectable practice lessons. [Learning Lab FAQ](https://support.pokemon.com/hc/en-us/articles/45562128423444-Pok%C3%A9mon-TCG-Live-Learning-Lab-FAQ) | Learn shows the five lessons, their duration and completion. Players can enter a lesson and return to the list. |
| Card Dex has its own place in the home menu for browsing and inspecting cards. [Pokémon’s Card Dex announcement](https://community.pokemon.com/en-us/discussion/19258/letter-to-the-community-july-10-2025) | Card Dex provides catalog search, inspection, and an Owned filter. Collect opens earned packs. |

The lobby uses SeaRealm’s physical deck boxes. The Open Ocean simulator deck uses the box labeled Pelagic Zone. Phone portrait places the deck above the match controls. Tablet landscape puts the deck and controls side by side.

Home and the other menus share the deck picker's static reef background. The mode banner uses each released card's complete illustration from the Sea Realm Production file, including the moonlit surface, sunset, and coral reef. [Tiger Shark](https://www.figma.com/design/xeol2YE0jCE0N5vAD6tjzx/?node-id=4077-17943) · [Reef Manta Ray](https://www.figma.com/design/xeol2YE0jCE0N5vAD6tjzx/?node-id=3402-606899) · [French Angelfish](https://www.figma.com/design/xeol2YE0jCE0N5vAD6tjzx/?node-id=3655-93218)

## Open on an iPhone from Safari

Open [SeaRealm](https://searealm.com/app/) in Safari. Tap **Share**, then **Add to Home Screen**, enable **Open as Web App** if shown, and tap **Add**. The Home Screen version loads the game and artwork over the internet and saves progress on the device. The native iOS build bundles the artwork for offline play.

## Development

Use Node 22.12+ (Node 24 is tested). From the repository root:

```sh
npm ci
npm --prefix apps/mobile ci
npm run mobile:dev
```

Build the actual offline bundle and check that every canonical card image is present:

```sh
npm run mobile:build
npm run mobile:test
npm run test:simulator
```

After building, start `npm --prefix apps/mobile run preview -- --port 4173 --strictPort`. In a second terminal, run `npm --prefix apps/mobile run test:browser` for installed Chrome. To run the same scenarios in WebKit, first install the pinned browser with `npm --prefix apps/mobile exec -- playwright install webkit`, then run `npm --prefix apps/mobile run test:webkit`. Both suites use isolated phone and tablet browser profiles, block external hosts, and exercise offline matches, lessons, collection saves and retries.

## Build on a Mac

1. Install Xcode 26 or newer and its command-line tools. The app's deployment target is iOS/iPadOS **16.4**, matching the shared Tailwind 4 interface's browser requirements.
2. Clone/copy this whole repository, install both sets of dependencies as above, and run `npm run mobile:ios` from the root. This rebuilds the bundle and syncs it into the checked-in Xcode project and its Swift Package Manager dependencies.
3. Run `npm --prefix apps/mobile run ios:open`. In Xcode select the App target and your development Team under Signing & Capabilities. The initial bundle identifier is `com.searealm.simulator`; change it in both `capacitor.config.json` and the target if your Apple account needs a different identifier, then sync again.
4. Run on an iPhone/iPad simulator and physical devices. Check rotation, card gestures, app switching/locking, force-quit and resume, native-save failure recovery, and a fresh launch in airplane mode.

### Create a signed archive for TestFlight

On a Mac with Xcode set up for your Apple Developer team, install both sets of dependencies and run this from the repository root. Replace the example Team ID and build number with your own.

```sh
npm run mobile:archive -- --team ABCDE12345 --build 2
```

The command rebuilds the offline game, syncs it into Xcode and archives the Release configuration for physical devices. It checks the signing team, bundle identifier, build number, and iPhone and iPad support before placing the archive in Xcode Organizer. It uses the signing assets available on the Mac. Add `--allow-provisioning-updates` if you want Xcode to obtain or update profiles using your signed-in account.

To distribute a beta, open **Window → Organizer → Archives** in Xcode, select the SeaRealm build, choose **Distribute App**, and finish the upload to the App Store Connect record for its bundle identifier. Once Apple processes the build, assign it to your TestFlight group. [Apple’s beta distribution guide](https://developer.apple.com/documentation/xcode/distributing-your-app-for-beta-testing-and-releases)

## Cloud Mac build

The `iOS Simulator Build` GitHub Actions workflow uses a standard `macos-26` hosted Mac with Xcode. It installs the locked dependencies, runs the app and simulator checks, bundles the offline game, compiles the shared `App` scheme, and launches the native app on an iPhone and an iPad simulator. Local Apple Vision text recognition waits for the actual home screen to render and rejects captures that still show the loading message. One artifact contains the simulator `.app` as a ZIP and the Xcode build log; a smaller preview artifact contains screenshots, recognized text, and launch details. Artifacts expire after three days. Fresh hosted simulators can spend several minutes on initial iOS data migration.

It runs on relevant pushes to `main` and the initial `codex/searealm-ios-cloud` branch, or manually once the workflow is present on the default branch. Standard Mac runner compute is free while this repository is public; the workflow skips private repositories pending a billing review. Artifact storage has separate account allowances. No Apple credentials or application secrets are used by this job.

The hosted workflow produces a simulator build. Use the signed archive procedure above for TestFlight and test native touch, save recovery, and offline relaunch on physical devices.

References: [GitHub Mac runners](https://docs.github.com/en/actions/reference/runners/github-hosted-runners), [Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions).

## Persistence and rewards

`src/native.mjs` hydrates a synchronous game-storage adapter before mounting React. On iOS it persists serialized writes through Capacitor Preferences (UserDefaults); the browser preview uses its own namespaced localStorage entry. Writes are serialized, coalesced when unchanged, and retained for retry on failure. The game continually saves at its existing stable checkpoints. A force-quit during an animation can resume from the previous stable checkpoint. Lessons save their completion; an interrupted lesson restarts.

This preview's collection belongs to this device. Removing the app removes the save. Cloud sync, player accounts, collection-based custom deck building, and purchases are not included. All existing practice decks remain available regardless of collected cards.

A pack reveals its cards after the device confirms the save. If saving fails, keep the app open and tap **Retry saving** to keep the original draw. If you close the app before it can write the draw, the pack is still available from the last successful save.

Free rewards are local game progress, **not verified purchase entitlements**. Before paid packs or physical-product redemptions, add server-validated eligibility, transaction verification, atomic/idempotent pack opening, ownership records, and account recovery. Do not import editable local inventory as paid ownership. Review the exact Apple purchase/redemption model before printing physical redemption codes.

The app's Xcode privacy manifest declares no app data collection and the UserDefaults required-reason API. Revisit that declaration, App Store disclosures, age/consent flows, and parental purchase controls whenever adding network services or SDKs. Pokémon's own controls differ across Pocket, Live, and child account types; the intended product principle is direct access to play with account/purchase controls where needed, not a blanket claim of identical compliance.

## Shared-source boundary

`SimulatorV2Experience` and `Simulator` accept an optional `appRuntime` containing storage, home navigation, accessibility preferences, and a lesson-completion callback. The website's default behavior remains intact. The app disables simulator telemetry and bug reporting, and substitutes small Vite adapters for Next's image/link APIs. Its content security policy permits local resources only. The app does not import the website layout or its Google Analytics component.

`scripts/mobile-assets.mjs` includes game images and portraits while excluding site-only pages and videos. `scripts/check-bundle.mjs` checks offline completeness and obvious analytics/server-secret leakage. The original logo is exported into native catalogs by `node apps/mobile/scripts/native-assets.mjs` (uses the repository's installed Sharp dependency).

References: [Capacitor iOS](https://capacitorjs.com/docs/ios), [Preferences and its privacy manifest](https://capacitorjs.com/docs/apis/preferences), [Tailwind browser compatibility](https://tailwindcss.com/docs/compatibility), [Pokémon Pocket account linking](https://support.pokemon.com/hc/en-us/articles/30331783530644-Pok%C3%A9mon-TCG-Pocket-Account-Link-and-Data-Transfer-FAQ), [Pokémon Live child accounts](https://support.pokemon.com/hc/en-us/articles/31174463607060-Pok%C3%A9mon-TCG-Live-Child-Account-FAQ).
