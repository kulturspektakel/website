# CrewCards in Google Wallet

Google Wallet CrewCards that match the Apple ones: the same fields, live updates,
voided when suspended, and tap to pay at the terminals via Smart Tap.

## Decisions

| Topic | Decision |
| --- | --- |
| Terminal read | **Smart Tap (NFC)**, the equivalent of Apple VAS |
| Card model | New `CrewCardType.GOOGLE_WALLET`: its own CrewCard row and 7-byte serial, one live card per holder, independent of Apple/physical cards |
| Issuing | `/crewcard` issues **nothing** yet. It replies with two buttons, "Apple Wallet" and "Google Wallet". Clicking one issues the card of that type (or hands out the live one again) and replaces the message with **only** that platform's 5-minute add link. Applies to Apple too. |
| Google object creation | When the add link is clicked: the route upserts the object, then redirects to the short "Save to Google Wallet" link |
| Saved-state tracking | **None.** Object id is `<issuer id>.<CrewCard.id>`. Updates PATCH every live Google card and treat 404 (never saved) as a no-op. |
| Notifications | Like Apple: a new "Neuigkeiten" message is sent with `addMessage` + `TEXT_AND_NOTIFY`. Google allows 3 notifications per pass per 24 h and rejects more (`QuotaExceededException`); those messages are then added as plain `TEXT`, shown on the pass without notifying. |
| Smart Tap key | **Reuse `pass-nfc.key`** (ECDSA P-256), so the terminals keep one private key. Rotating it means rotating both wallets together. |
| Design | Generic pass mirroring the Apple pass (red `#e41339`, same logo). Labels come from `CrewCard.pkpasstemplate/pass.json` so both stay in sync. |
| Scope | Website, DB, Slack and console setup in detail; terminal firmware only as notes (last section) |

## 1. Database (`yarn db:generate`, migration reviewed before `yarn db:migrate`, local .env = prod)

- Add `GOOGLE_WALLET` to `CrewCardType` in `src/utils/enums.ts` (the pgEnum is
  built from it, so the migration is `ALTER TYPE … ADD VALUE`).
- `CrewCard_walletAuthToken_check` → `cardType <> 'APPLE_WALLET' OR
  walletAuthToken IS NOT NULL`. Google cards have no PassKit token.
- `walletPass` / `passUpdatedAt` are reused as is: the snapshot does not depend
  on the platform.
- The existing unique index `(holderId, cardType) WHERE live` already gives one
  live Google card per holder.

Add an `isWalletCard(cardType)` helper and switch the `=== APPLE_WALLET` checks
that mean "any wallet card" over to it (`crewCards.server.ts` voided lists,
`crewCardPass.server.ts`, `slack/crewCardLost.ts` labels, dashboard/holder page
labels). Checks that are really Apple-only (web service, PassKit download) stay.

## 2. Issuing from Slack (`src/server/slack/crewCard.ts`, `interaction.ts`)

- `/crewcard` → upsert viewer, then an ephemeral reply: validity info (if a
  card would be issued, the `crewCardInfoMrkdwn` text) plus two buttons,
  `crewcard-wallet-apple` and `crewcard-wallet-google`. A button is only shown
  when its platform is configured; with neither, the reply is the plain
  holder-page link as today.
- `interaction.ts` `block_actions` → new case for both action ids:
  `walletCardFor(viewerId, now, cardType)` (gets a `cardType` parameter;
  replaces only a card of that type), the `#crewcards` post on issuance (moved
  here from the command), then `response_url` with `replace_original: true`:
  - Apple: `…/crewcard/<pageToken>?pass=<token>` (the existing flow, unchanged)
  - Google: `…/api/crewcard/wallet/google/<token>`
  plus the "bisherige Wallet-CrewCard deaktiviert" line when one was replaced.
  `response_url` is valid for 30 minutes, so a late click still works.
- The download token (`crewCardPassToken.server.ts`) is reused as is. It signs
  the card id, and each route checks the card type.

## 3. Google pass (`src/server/googleWallet/crewCard.server.ts`)

- `crewCardGoogleWalletClass()`: `genericClass`, id `<issuer>.crewcard`,
  `enableSmartTap: true`, `redemptionIssuers: [issuer id]`,
  `multipleDevicesAndHoldersAllowedStatus: 'ONE_USER_ALL_DEVICES'`, and a
  `classTemplateInfo.cardTemplateOverride` for the rows. Added to
  `yarn wallet:google:sync` next to the EDEKA class.
- `crewCardGoogleWalletObject(card, fields)` from the same inputs as
  `buildCrewCardPass`:
  - `id` `<issuer>.<CrewCard.id>`, `cardTitle` "CrewCard",
    `header` = holder name, `subheader` = `KULT2027 · BONBUDE`
  - `textModulesData`: Buchungen (EUR), Badges, Gültig bis; Karten-ID
  - `validTimeInterval.end` = `validUntil` (Google expires it itself)
  - `state`: `INACTIVE` when suspended, otherwise `ACTIVE`
  - `smartTapRedemptionValue` = `encodeCrewCardPayload(serial, kultEpoch(validUntil))`,
    the same string Apple's NFC message carries, so the terminal decodes it the same way
  - `hexBackgroundColor`, logo (a `public/crewcard/google-wallet-logo.png` exported from the Apple logo)
- Extend `WalletResource`/`client.server.ts` with a `patchGoogleWallet`
  (PATCH, returns `'missing'` on 404) and `addGoogleWalletMessage`.

## 4. Add route (`src/routes/api.crewcard.wallet.google.$token.ts`)

Mirrors `handleAppleWalletPass`: verify the token, load the card, redirect to
the holder page unless it's a live `GOOGLE_WALLET` card and Google Wallet is
configured. Then `refreshCrewCardPass(card.id)` (creates the snapshot),
`upsertGoogleWallet('genericObject', object)`, and a 302 to
`saveToGoogleWalletUrl({genericObjects: [{id, classId}]})`. Handler lazy-loaded
like the Apple one. The JWT's `origins` includes `www.kulturspektakel.de`.

## 5. Updates and voiding (`crewCardPass.server.ts`, `crewCards.server.ts`)

- `refreshCrewCardPass` handles both wallet types. After the commit, if the
  snapshot changed:
  - Apple: `pushToCrewCardDevices` (as today)
  - Google: `patchGoogleWallet('genericObject', object)`. A 404 means nobody
    saved it: no-op. If `message` changed, also `addGoogleWalletMessage` with
    `TEXT_AND_NOTIFY` (the message id is derived from the text, so a retry
    doesn't add it twice).
- `refreshHolderWalletPasses` selects both wallet types (still never throws,
  Sentry on failure).
- `pushVoidedPasses` → `voidWalletPasses`: Apple pushes, Google PATCHes
  `state: 'INACTIVE'` (404 ignored). This covers replaced, reassigned and lost
  cards, since the terminals reject them via the suspended list anyway.
- Google has rate limits per object (and notifications are limited to about
  3/day). The refresh only fires on real changes, so it stays well below them.

## 6. Setup (manual, Pay & Wallet console; Terraform unchanged)

1. Publishing access for the issuer (needed anyway; in demo mode only test
   users can save passes).
2. There is no access request: Smart Tap is enabled by uploading a key. In the
   console: **Google Wallet API → Additional features → Add an authentication
   key**. Upload the public half of `pass-nfc.key` as a `.pem`
   (`openssl ec -in pass-nfc.key -pubout -out smarttap-public.pem`), key
   version `1`, then **Create authentication key**.
3. ✅ Done 2027-01-02: key version 1 uploaded, **Collector ID `68098904`**.
   The Collector ID is shown once the key is uploaded (also readable as
   `smartTapMerchantData.smartTapMerchantId` via
   `GET walletobjects/v1/issuer/<issuer id>`). Store it with the terminal config.
   The issuer is its own redemption issuer (`redemptionIssuers` on the class).
   The website needs no new secret: it never sees the private key.
4. `yarn wallet:google:sync` to create the CrewCard class.

Without the key (step 2) the pass still works for display; tapping does
nothing. So the website part can ship before the terminals are ready.

Google says "You must be certified in order to use this protocol". That is
terminal certification, aimed at terminal vendors (HID, Ingenico, PAX, …;
contact: support.google.com/pay/merchants/contact/smarttap_configuration).
Whether our own terminals need it, and whether Google hands out the
protocol spec without it, is the biggest open point.

## 7. Tests (few, targeted)

- `crewCardGoogleWalletObject`: fields, `INACTIVE` when suspended,
  `smartTapRedemptionValue` equals the Apple NFC payload.
- `refreshCrewCardPass` on a Google card: PATCHes on change, treats 404 as
  no-op, calls `addMessage` only when the message changed (API mocked).
- Slack button interaction: issues a card of the chosen type and leaves the
  other type alone.
- Extend `crewCardSuspension.e2e.test.ts` with a Google card being voided.

## 8. Terminal firmware (notes, outside this repo)

- Implement **Google Smart Tap 2.1** as a reader alongside Apple VAS: SELECT
  OSE → SELECT Smart Tap → NEGOTIATE SECURE CHANNEL (the terminal signs with
  `pass-nfc.key` as the long-term key, version 1, plus an ephemeral ECDH key)
  → GET DATA → decrypt → the service object's redemption value.
- Configure the Collector ID from step 6.2.
- The redemption value is the same base64url payload as the Apple VAS message,
  so after the read everything (decode, suspended list, validity) is shared.
- OSE polling: advertise Smart Tap to Android phones. An iPhone, which answers
  VAS, is unaffected.

## Risks / open points to verify during implementation

- Terminal certification for self-built terminals (see section 6). Ask Google first.
- Generic passes support Smart Tap (Google's pass-configuration docs show
  `enableSmartTap`/`redemptionIssuers` on `genericClass` and
  `smartTapRedemptionValue` on `genericObject`).
- Google's docs don't name the curve. Their demo key looks like P-256, which
  matches `pass-nfc.key`; the console accepting the upload confirms it.
