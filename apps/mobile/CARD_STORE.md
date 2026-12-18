# SeaRealm progression and Apple setup

The game works with Apple sales switched off. All cards, decks and badges can be earned through play. The normal Shop shows earned credits. No checkout sells credits, packs, extra draws, rerolls, tickets or random content.

## Progression

A new approved account chooses Coral Garden, Open Ocean or Darkness Shroud. A second device adopts the first synced starter. Saves from before this choice retain Coral Garden, old three-card draws and historical prices. Unopened rewards use the new nine-card draw.

Each player starts with a complete 60-card deck and a welcome Dive Pack. Finishing a lesson for the first time and finishing each match grant one pack each. The game records an online result when the player visits its finished match. A result counts once, including after a resume. The first slot picks a missing Card Dex entry when possible. Four slots prioritize different missing cards in the player's chosen template. Choose **Collect for this deck** in Decks or change the goal in Collect. The device remembers the choice and moves to the nearest incomplete template when it is finished. Spare slots can help other decks. All nine cards are distinct within a pack. Players can earn all 192 collectible cards, including cards outside the seven deck lists. The 14 shared Conditions affect matches only. Old pack draws and receipts remain readable at their original prices.

**Decks** counts the required quantities in each template. Three out of four copies fill three slots. Shared copies count toward multiple decks. Every template remains available as a computer opponent. A completed template becomes playable automatically. **Profile** shows nine badges. The Reef, Oceanic and Deep Set badges each open their own Card Dex list. Four cards without a printed set are in Other cards. Completionist counts one of each playable or collectible Card Dex ID across all sets and Deck Master requires all seven complete templates.

## Credit prices

Each completed game earns 20 credits regardless of the outcome. The time estimates assume ten minutes per match. They exclude the existing one-time bonuses of 30 credits for a first lesson, 60 for finishing three games and 100 for winning three. There is no play timer or daily streak.

| Base rarity | Credits per copy | Base pace | Suggested US price |
| --- | ---: | ---: | ---: |
| Common | 20 | 1 match · 10 minutes | $0.29 |
| Uncommon | 90 | 5 matches · 50 minutes | $1.49 |
| Rare | 360 | 18 matches · 3 hours | $4.99 |
| Holo Rare | 1,200 | 60 matches · 10 hours | $9.99 |

These credit prices override the base rarity. Suggested Apple prices are unchanged and sales remain disabled.

| Cards | Credits per copy | Matches before bonuses |
| --- | ---: | ---: |
| Coral | 20 to 600 | 1 to 30 |
| Ocean Sunfish | 600 | 30 |
| Basking Shark and Whale Shark | 800 | 40 |
| Both manta rays, Humpback Whale and Megamouth Shark | 1,000 | 50 |
| Fish, including fish printed as Apex or Predator, except Great White | Up to 1,000 | Up to 50 |
| Colossal Squid, Blue Whale and Great White | 1,500 | 75 |

Run `node apps/mobile/scripts/simulate-progression.mjs` to check the pacing after a change. A simulation of 100 free collections per starter, opening the welcome pack and one pack per game with no lessons or spending, reached a second deck after a median of 7 matches for Coral Garden and 11 for each other starter. All seven decks took a median of 39–40 matches and the Card Dex took 48–49. These are estimates for the automatic goal, not requirements.

The highest listed printing sets the base tier for a gameplay ID. Cards without print metadata use Common pricing. Alternate printings share one inventory entry. Tiers do not promise a foil effect. The UI uses the localized price returned by StoreKit. Apple lists [US prices starting at $0.29](https://developer.apple.com/in-app-purchase/).

To refresh the catalog after editing card data, run `node apps/mobile/scripts/card-catalog.mjs`. Both builds check for catalog drift. Preserve previously charged credit prices in the receipt validator when changing prices. To export the product worksheet from the repository root, run `node apps/mobile/scripts/apple-products.mjs apple-products.json`. This JSON lists the suggested identifiers, English display text and prices for setup. It makes no external changes.

## Release checklist

1. Deploy compatible account and match APIs together with the mobile build. Back up existing progress before rollout. Older clients only understand three-card rewards. They keep the old format until an upgraded client syncs. After that, older clients receive HTTP 426 for this account and must update to resume sync. Use an isolated database for the first sandbox test. Install the base schemas in [the app README](README.md) and then apply [player-card-entitlements.sql](../../supabase/player-card-entitlements.sql). Only the service role can record signed purchases.
2. In App Store Connect, configure the paid applications agreement and the app with bundle ID `com.searealm.simulator`. Create the **non-consumable** products from the worksheet, localize them, select their prices, and provide the required review information. Keep Family Sharing and promoted purchases off. An Apple Account can buy one copy of each card, linked to the purchasing SeaRealm player. Further copies can be earned. The shop prevents buying beyond the four-copy limit. Conditions have no products.
3. Set the server environment to `APPLE_CARD_ENVIRONMENT=Sandbox` for a TestFlight sandbox or `Production` for live purchases. Production also needs the numeric `APPLE_CARD_APP_ID` from App Store Connect. Configure App Store Server Notifications **V2** to send to `/api/apple/cards` on the matching server. The server accepts one environment at a time. Use separate hosts and databases to test both at once. The current native app targets the configured SeaRealm site origin. Point a separate sandbox build at its matching server before testing. Never mix sandbox and production accounts or ledgers.
4. Confirm the existing Supabase email-code template works. The adult check sends a fresh sign-in code only to the verified adult account address. With the server and products ready, set `APPLE_CARD_SALES=true` in the test environment. Open **Shop → Grown-ups**, verify the code, choose a card and confirm the displayed Apple price. The adult view locks on backgrounding, closing, after one checkout or after five minutes. Set sales to false to stop new offers while retaining the configured environment for previous entitlements.
5. Test a real signed sandbox build on a Mac and iPhone. Exercise checkout cancellation, Ask to Buy approval after relaunch, network loss before acknowledgment, a second device, restore, another SeaRealm account, refund and refund reversal. Verify a non-owner never gets the card. Inspect server notifications and verify that the production runtime supports the Apple library’s certificate and online revocation checks. An Xcode-local transaction cannot grant a server card. The server requires signed Sandbox or Production data.
6. Check the app privacy details and adult flow against the [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/), particularly sections 1.3 and 3.1.1. Review the price tiers and card names in App Store Connect before enabling production sales.

## Verification and storage

The native bridge passes a verified Apple JWS to the account service. [Apple’s server library](https://github.com/apple/app-store-server-library-node) verifies it with the pinned [Apple Root CA G3](https://www.apple.com/certificateauthority/). The service checks the bundle, environment, product, ownership, quantity and signed account token. The database deduplicates the original transaction ID and orders refunds and restores by Apple’s signed date. It stores the environment, original ID, player ID, card ID, signed time and revocation flag. No card payment details or signed payloads are kept in the game save.

Verified entitlements are overlaid on earned copies. Editing a device save cannot create a paid transaction. Normal gameplay and free rewards still originate on the device, so this is not a server-authoritative competitive economy. The multiplayer service checks deck eligibility against synced ownership. The active board keeps its original snapshot.
