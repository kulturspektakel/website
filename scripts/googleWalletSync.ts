/**
 * Creates or updates the Google Wallet classes and objects defined in code
 * (src/server/googleWallet/). Run once after setting up the issuer account and
 * again after changing a design:
 *
 *   yarn wallet:google:sync
 *
 * Needs GOOGLE_WALLET_ISSUER_ID and GOOGLE_WALLET_SERVICE_ACCOUNT_KEY_JSON in
 * .env (`yarn sync:env`).
 */
import 'dotenv/config';
import {
  isGoogleWalletConfigured,
  upsertGoogleWallet,
} from '../src/server/googleWallet/client.server';
import {
  edekaGoogleWalletClass,
  edekaGoogleWalletObject,
  edekaSaveToGoogleWalletUrl,
} from '../src/server/googleWallet/edekaCard.server';
import {crewCardGoogleWalletClass} from '../src/server/googleWallet/crewCardClass.server';

if (!isGoogleWalletConfigured()) {
  console.error(
    'Google Wallet is not configured: set the issuer id in terraform/production.tf, apply, then `yarn sync:env`.',
  );
  process.exit(1);
}

// The class first: an object needs an existing class.
const edekaClass = edekaGoogleWalletClass();
console.log(
  `loyaltyClass ${edekaClass.id}: ${await upsertGoogleWallet('loyaltyClass', edekaClass)}`,
);
const edekaObject = edekaGoogleWalletObject();
console.log(
  `loyaltyObject ${edekaObject.id}: ${await upsertGoogleWallet('loyaltyObject', edekaObject)}`,
);
console.log(`\nSave link: ${edekaSaveToGoogleWalletUrl()}`);

// CrewCards: only the class. Each card's object is created when its holder
// adds it (src/server/googleWalletPass.ts).
const crewCardClass = crewCardGoogleWalletClass();
console.log(
  `genericClass ${crewCardClass.id}: ${await upsertGoogleWallet('genericClass', crewCardClass)}`,
);
