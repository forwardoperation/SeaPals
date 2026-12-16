# SeaRealm for iPhone and iPad

The iOS app bundles the SeaRealm simulator and artwork with Capacitor and Vite. It connects to SeaRealm for sign-in, synced progress, profiles, friend matches and Ranked matchmaking. Website and app share the same rules, opponent, cards and lesson components.

## Included

- A full-screen ocean film with Ranked, Casual and Learn controls above the bottom navigation.
- All 206 canonical card images bundled for offline play.
- Local match checkpoints, lesson progress, settings, and a card collection.
- The Coral Garden starter collection, one welcome pack, and one discovery pack per newly completed lesson. Each pack contains three distinct cards and guarantees an unowned card when possible. Replaying a lesson cannot award another copy of its reward.
- A searchable Card Dex with Owned and Missing filters, offline creature field notes, three-card pack reveals, and controls for motion and reading speed.
- An iPhone/iPad Xcode project, app icon, launch artwork, and required-reason privacy declaration for Preferences.

An adult-managed SeaRealm account is required to play. Players can use their collection and custom decks across devices. The digital Shop accepts credits earned by playing. Each Casual win awards 20 credits. One-time challenges award 30 for completing a guided lesson, 60 for finishing three matches, and 100 for winning three Casual matches. Prior local wins still count. The Shop applies rewards to existing progress. Discovery packs cost 40 credits and individual cards cost 20–60. Purchased packs appear in Collect, and purchased cards are available in the deck editor.

## Lobby and navigation

After the first sign-in, Home opens with **Build Your First Reef** and then remembers your chosen mode. Use **Card Dex** to inspect any creature and read its field notes. **Shop → Collect** shows packs ready to open. The bottom bar links to Home, Decks, Card Dex, Shop, and Profile. The menu on Profile opens Inbox, Settings, and the Rulebook.

**Casual → Play → Play a friend** opens the challenge list. Home also shows invitations, pending deck selections, and games you can resume. Computer, friend and Ranked matches use the same simulator board. Tap a card to inspect it or drag a playable card onto your reef.

### Player accounts and friends

1. Connect to the internet. An adult enters their email address, confirms account approval and taps **Send code**. Players under 13 should ask a parent or legal guardian to manage the account.
2. Enter the one-time code from Supabase in SeaRealm and tap **Verify code**. The app keeps the signed-in session. On the web, **Other sign-in options** opens `/app/account` for Google or an email link and returns to the web app’s Profile screen.
3. For a new account, the adult chooses **Create account & join the newsletter** or **Create account only**. Both unlock play. The first requests a separate confirmation email from Kit. Every newsletter includes an unsubscribe link. Signing in again preserves the existing choice.
4. To play a friend, open **Profile**, choose a player name and share your friend code. The other player must accept the friend request. **Sign out** returns to the account screen.

For release, apply the [player schema](../../supabase/players-social.sql) first, followed by [account progress](../../supabase/player-game-progress.sql), [friend matches](../../supabase/players-matches.sql), [Ranked](../../supabase/players-ranked.sql), [Ranked statistics](../../supabase/players-match-stats.sql), then [leaderboard and personal records](../../supabase/players-rankings-report.sql). Apply these migrations before deploying the match and statistics APIs. The account routes use the website’s existing Supabase and account-approval configuration. Profile shows the sync status and offers a retry if a save is interrupted.

Before distributing a build, deploy the matching `/api/players` routes, including `/api/players/access`. In Supabase Authentication, include the numeric code `{{ .Token }}` in both the **Confirm signup** and **Magic Link** email templates. Keep the existing `{{ .ConfirmationURL }}` links for web sign-in. Check both new and returning accounts with a test mailbox. For an in-app sign-in, use the code in the app that requested it.

On **Profile**, select **Challenge** beside an accepted friend. The recipient opens the invitation on Home or Profile. After accepting, each player picks a starter or a synced, legal custom deck. Once both decks are ready, the simulator opens.

Tap the opening coin to reveal who takes the first turn of Round 1. The server saves one toss for both players. Each sees their assigned side, Reef Fish or blank. Reconnecting never changes the result.

Both players can set up independently, even if the other player is offline. Spend up to 3 RP on base Corals and Creature Schools. After placing at least one Foundation, tap **Finish setup** whenever you're ready. You can save RP for later, and reaching zero still leaves you in control until you finish. Each player sees when the other is ready. Both reefs stay hidden until both players finish. The coin winner then takes the first turn.

At the start of each round, simulator-v2 shows whose turn it is and reveals the same Condition card to both players. Tap **Continue** when you're done reading. The other player can continue independently. RP flies into the active bank before the draw tray opens. Tap the purple Condition button between the reefs to review the rule. A **+1** or **+2** means earlier Conditions are still in play. Select a card in that view to check each player's remaining discount.

Use the draw tray to choose Foundation or Pals. Tap a creature in play, choose its attack, select a marked target and stop the dice. The server resolves both rolls, including defense when the other player is away. **End Turn** passes play. The simulator menu shows the last attack, match log and concession option. You can leave with the back arrow and resume later without disturbing a saved computer game.

Corals and Creature Schools placed during setup can first upgrade in Round 2. Later placements and upgrades also wait a full turn before the next stage. Tap a stage card to check eligibility. When you upgrade, both players see the animation on the same Foundation. Returning to an unchanged board won't replay it.

For a search such as Crab Trap, tap the artwork to read a card and use **Select** to pick copies. **Close** returns to your hand without spending the Support or RP. **Add Selected** commits all picks together. The other player only sees results the card says to reveal. When a search follows an ability you've already used, completing the search continues that ability. A draw effect uses the same Foundation and Pals controls as the start of a turn.

Friend and Ranked matches share the online rules. The server validates each move and saves the match. Each device receives its own hand, visible cards, pile counts and legal choices. Moving an existing coral or slot changes only your view. Online abilities spend RP at activation, and some On Play and invasive creature effects still differ from computer games.

**Ranked → Play** opens the match list. Choose a deck, then tap **Find opponent**. The server keeps a private snapshot of that deck for up to seven days, even if the player closes the app or edits their original deck. There is one open search per account. The closest available rating wins, with the oldest search breaking ties. A match always needs two different accounts. Two players can have one open Ranked game and one separate friend match at the same time. Cancel an unmatched search from Ranked.

Players can have up to three active Ranked games. The Home badge counts games where they still need to finish setup or take a turn. Open Ranked to see the nearest deadline first and revisit recent results. Deadlines use the server clock and display in local time. Both players share 48 hours from pairing to finish setup. If neither finishes or either player never moves, an expired setup closes without changing ratings. Otherwise the unfinished player loses on timeout. Round 1 starts a fresh 48-hour clock, as does each later turn. An explicit concession always counts as a loss. The service settles overdue games on the next request from either participant. Players must check the app for turns. There are no push notifications or automatic emails.

A rated game updates both Elo ratings atomically (starting rating 1000, K = 32). Tied players share a place. Previous CPU records never affect this ranking. Ranked uses the same online rules preview as friend matches. The server assigns new aliases per game and only returns the player's own deck name.

**Ranked → Rankings** shows the top five players by rating, your own position and the full leaderboard on demand. A stable generated sea creature alias identifies each rated player on the leaderboard. In-game aliases are separate. **My stats** includes your last ten results, current and best streaks, outcomes and performance by deck. Only the signed-in account can read its own breakdown.

**All players** and the website’s **Simulator Analytics → Ranked** at `/simulator-v2/analytics#ranked` share aggregate data from Ranked matches only. Public figures need five finished matches and three players. Deck and head-to-head breakdowns need at least three players per deck. Timeouts are excluded from deck, round and first-player statistics. Unanswered starts appear separately from completed results. No names, account IDs, custom deck names, or game logs are exported.

**Friend requests** appear as a red count on Profile. The app polls about every ten seconds while visible and checks when returning to the app. View, accept or decline requests in Profile or **Casual → Play → Play a friend**. Accepting or declining updates the count immediately. Send a challenge using the friend’s name. A friend match never contributes to the leaderboard or Ranked reports.

**Casual → Play** offers a friend challenge or a computer game. Pick Easy, Medium or Hard, then **Play computer**. Choose your deck, choose the computer’s deck and tap **Play match**. Resume restores the game’s decks and difficulty. Match setup also offers a custom victory target.

**Learn** opens the next guided lesson. **Decks → Create custom deck** opens a card library with owned/all, type, set, and rarity filters. Sort by rarity, name, or collector number. Tap a card to add or remove a quantity. Saving opens that deck in the lobby. Swipe through all saved decks or tap **My decks** to select one by name. A draft shows its outstanding rule and an **Edit draft** action. A legal 60-card deck using owned copies can start a match. A saved match retains the deck list it started with. Existing workshop drafts are imported into Decks.

### Pokémon TCG Live flow audit

| Documented behavior in Live | SeaRealm implementation |
| --- | --- |
| Players can set a valid deck as active. [Pokémon Support on active decks](https://support.pokemon.com/hc/en-us/articles/51315704243476-Why-can-t-I-use-my-card-or-deck-in-Pok%C3%A9mon-TCG-Live) | The Play picker and Decks tab share the player’s active deck. The computer’s selection is remembered separately. |
| Learn opens replayable, individually selectable practice lessons. [Learning Lab FAQ](https://support.pokemon.com/hc/en-us/articles/45562128423444-Pok%C3%A9mon-TCG-Live-Learning-Lab-FAQ) | Learn shows the five lessons, their duration and completion. Players can enter a lesson and return to the list. |
| Card Dex has its own place in the home menu for browsing and inspecting cards. [Pokémon’s Card Dex announcement](https://community.pokemon.com/en-us/discussion/19258/letter-to-the-community-july-10-2025) | Card Dex provides catalog search, inspection, and an Owned filter. Collect opens earned packs. |

The lobby uses SeaRealm’s physical deck boxes. The Open Ocean simulator deck uses the box labeled Pelagic Zone. Phone portrait places the deck above the match controls. Tablet landscape puts the deck and controls side by side.

[OceanBackdrop](src/OceanBackdrop.jsx) shares one muted film between menu pages, switching crops on rotation. A frame from the same film remains visible when autoplay is blocked, data saving is active or motion is reduced.

## Open on an iPhone from Safari

Open [SeaRealm](https://searealm.com/app/) in Safari. Tap **Share**, then **Add to Home Screen**, enable **Open as Web App** if shown, and tap **Add**. The Home Screen version loads the game and artwork over the internet, saves progress on the device, and syncs eligible progress when signed in. The native iOS build bundles the artwork for offline play.

## Development

Use Node 22.12+ (Node 24 is tested). From the repository root:

```sh
npm ci
npm --prefix apps/mobile ci
npm run mobile:dev
```

The Vite server alone serves the app shell. To exercise sign-in against a configured local Next.js backend, run `npm run mobile:web`, then `npm run dev` from the repository root and open `/app/index.html` on that server. The Playwright suite uses simulated accounts and isolated saves.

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
4. Test on an iPhone, an iPad and the simulator. Check first sign-in, email AutoFill, both newsletter choices, profile sync, friend challenges, sign-out, rotation, card gestures, app switching and save recovery. In airplane mode, check that a fresh install stays at sign-in and a previously synced player can resume solo play.

### Upload a beta from Windows

[SeaRealm TestFlight](../../.github/workflows/ios-testflight.yml) runs on a standard GitHub-hosted Mac when the repository owner pushes an `ios-beta-N` tag. Use a new positive integer for each uploaded build. The tag must point to reviewed code. Pushing the tag also runs the separate iPhone and iPad simulator checks.

1. In GitHub, protect the `testflight` environment with a required owner review and allow only the exact release tag. Keep admin bypass disabled. Do this before adding any secrets.
2. Push the tag. The first Mac tests the app, builds an unsigned device archive, and stores it as a one-day artifact. Check the run, tag and commit before approving the upload.
3. For the signing job, set environment secrets `APPLE_TEAM_ID`, `APPLE_ISSUER_ID`, `APPLE_KEY_ID` and `APPLE_API_KEY` (the raw multiline .p8). Use a temporary team key authorized for cloud distribution signing. An Admin key has broad privileges across your team. Never commit it or put it in a workflow input, repository-wide secret, or build artifact.
4. Approve the matching deployment. A fresh Mac verifies the archive checksum, bundle ID, build number and device platform. Xcode cloud-signs the archive and uploads it to App Store Connect. Revoke the temporary key in Apple after the attempt, remove its environment secrets and delete the local key file.
5. Check processing in **TestFlight → Builds** before assigning testers. A successful upload alone does not invite anyone or submit the app for public review.

### Create a signed archive for TestFlight on a Mac

On a Mac with Xcode set up for your Apple Developer team, install both sets of dependencies and run this from the repository root. Replace the example Team ID and build number with your own.

```sh
npm run mobile:archive -- --team ABCDE12345 --build 2
```

The command rebuilds the offline game, syncs it into Xcode and archives the Release configuration for physical devices. It checks the signing team, bundle identifier, build number, and iPhone and iPad support before placing the archive in Xcode Organizer. It uses the signing assets available on the Mac. Add `--allow-provisioning-updates` if you want Xcode to obtain or update profiles using your signed-in account.

To distribute a beta, open **Window → Organizer → Archives** in Xcode, select the SeaRealm build, choose **Distribute App**, and finish the upload to the App Store Connect record for its bundle identifier. Once Apple processes the build, assign it to your TestFlight group. [Apple’s beta distribution guide](https://developer.apple.com/documentation/xcode/distributing-your-app-for-beta-testing-and-releases)

## Cloud Mac build

The `iOS Simulator Build` GitHub Actions workflow uses a standard `macos-26` hosted Mac with Xcode. It installs the locked dependencies, runs the app and simulator checks, bundles the game, compiles the shared `App` scheme, and launches the native app on an iPhone and an iPad simulator. Local Apple Vision text recognition checks for the first-launch sign-in screen and rejects captures showing the loading message or game navigation. One artifact contains the simulator `.app` as a ZIP and the Xcode build log. A smaller preview artifact contains screenshots, recognized text and launch details. Artifacts expire after three days. Fresh hosted simulators can spend several minutes on initial iOS data migration.

It runs on relevant pushes to `main` and the initial `codex/searealm-ios-cloud` branch, or manually once the workflow is present on the default branch. Standard Mac runner compute is free while this repository is public; the workflow skips private repositories pending a billing review. Artifact storage has separate account allowances. No Apple credentials or application secrets are used by this job.

The hosted workflow produces a simulator build. Use the signed archive procedure above for TestFlight and test native touch, save recovery, and offline relaunch on physical devices.

References: [GitHub Mac runners](https://docs.github.com/en/actions/reference/runners/github-hosted-runners), [Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions).

## Persistence and rewards

`src/native.mjs` hydrates a synchronous game-storage adapter before mounting React. On iOS it persists serialized writes through Capacitor Preferences (UserDefaults); the browser preview uses its own namespaced localStorage entry. Writes are serialized, coalesced when unchanged, and retained for retry on failure. The game continually saves at its existing stable checkpoints. A force-quit during an animation can resume from the previous stable checkpoint. Lessons save their completion; an interrupted lesson restarts.

The first approved account in each app or browser adopts any guest save from earlier builds. Each account then gets a separate cache. The app syncs custom decks, cards and packs, purchases made with earned credits, completed lessons and match results. The solo match currently on the board, the selected deck and accessibility settings stay on that device. A previously synced player can continue solo play during an outage. The app keeps offline edits for the next connection. First sign-in, friend matches and Ranked need a connection.

Two devices opening the same pack keep the first synced draw. Each receipt and finished match counts once. Concurrent changes to the same custom deck keep both versions, with a **(device copy)** suffix on the second. If two offline devices spend the same credits, the first synced purchase is kept and Profile explains the adjustment.

A pack reveals its cards after the device confirms the save. If saving fails, keep the app open and tap **Retry saving** to keep the original draw. If you close the app before it can write the draw, the pack is still available from the last successful save.

Synced rewards come from device-originated solo game progress. Paid packs or physical-product redemptions would need separately verified transactions and eligibility records.

The [iOS privacy manifest](ios/App/App/PrivacyInfo.xcprivacy) covers account email, player identifiers, in-game friendships, gameplay saves, earned-credit purchases and approval records. Its Contacts entry describes SeaRealm friendships. The app does not read the device’s address book. The email entry covers authentication and optional newsletter delivery. Before release, review the Xcode privacy report and [App Store Connect disclosures](https://developer.apple.com/app-store/app-privacy-details/) together.

## Multiplayer and simulator-v2

Friend and Ranked games use the same board as computer games. Compare the interactions below when changing the online rules or the board. The server owns the result of a move. The device handles previews, selection and playback.

| Area | What to check | Regression coverage |
| --- | --- | --- |
| Opening and rounds | One shared toss, independent setup, explicit finish, Condition reveal, persistent rules, RP collection and no repeat reveal on reload | [Two-player match](e2e/friend-match.spec.mjs) |
| Search and draw | Inspect art, edit duplicate picks, cancel before spending, commit once, keep private choices out of the other player's view and split draws across piles | [Crab Trap](e2e/online-search.spec.mjs), [search rules](../../src/lib/friendMatchSearch.test.mjs), [Explorer and Scavenge](e2e/friend-match.spec.mjs) |
| Upgrades | Check both seats in Round 1, upgrade in Round 2 and verify placement, one RP charge and one celebration per screen | [Two-player upgrade](e2e/online-upgrade.spec.mjs), [board updates](../../src/app/simulator/onlineSimulatorState.test.mjs) |
| Combat | Cancel targeting, choose a marked target, stop the roll, read the result and resume from the other seat | [Two-player match](e2e/friend-match.spec.mjs) |

Remaining differences include the compact online prompts for excess hand discards, sacrifices and some noncombat rolls. These still use [OnlineMatchControls](../../src/app/simulator/OnlineMatchControls.jsx). Some online abilities commit a cost before the follow-up choice, so closing a picker cannot undo an already saved move.

## Shared-source boundary

`SimulatorV2Experience` and `Simulator` accept an optional `appRuntime` containing storage, home navigation, accessibility preferences, and a lesson-completion callback. The website's default behavior remains intact. The app disables simulator telemetry and bug reporting, and substitutes small Vite adapters for Next's image/link APIs. The native app loads bundled resources and sends player requests through Capacitor HTTP to specific HTTPS endpoints on searealm.com. The web app uses same-origin requests. The app does not import the website layout or its Google Analytics component.

`scripts/mobile-assets.mjs` includes game images and portraits while excluding site-only media. Vite bundles the silent Moorea sunset footage directly from `src/media`. The two 30-second edits run at 24 fps. A blacktip reef shark crosses near 6 seconds and an emperor angelfish returns from the right near 20 seconds. Both are rendered from the owner's rigged Tripo models and composited into the film. The app plays a single video without loading meshes or running a second animation loop.

The waterline is centered on the 1920 × 1840 master. The portrait edit uses the center 1440 × 1840 scaled to 1080 × 1380. Landscape uses a 1920 × 1080 center crop. Keep these crops aligned with the header positioning in `styles.css`. Only the active orientation plays. Sign-in and menus keep their illustrations for reduced motion, Data Saver and unavailable playback. Match boards have no background video.

`scripts/check-bundle.mjs` checks offline completeness, including both MP4s, and obvious analytics/server-secret leakage. The original logo is exported into native catalogs by `node apps/mobile/scripts/native-assets.mjs` (uses the repository's installed Sharp dependency).

References: [Capacitor iOS](https://capacitorjs.com/docs/ios), [Preferences and its privacy manifest](https://capacitorjs.com/docs/apis/preferences), [Tailwind browser compatibility](https://tailwindcss.com/docs/compatibility), [Pokémon Pocket account linking](https://support.pokemon.com/hc/en-us/articles/30331783530644-Pok%C3%A9mon-TCG-Pocket-Account-Link-and-Data-Transfer-FAQ), [Pokémon Live child accounts](https://support.pokemon.com/hc/en-us/articles/31174463607060-Pok%C3%A9mon-TCG-Live-Child-Account-FAQ).
