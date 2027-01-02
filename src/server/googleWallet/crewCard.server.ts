import {randomUUID} from 'node:crypto';
import appleTemplate from '../appleWallet/CrewCard.pkpasstemplate/pass.json';
import type {WalletPassFields} from '../db/schema';
import {
  addGoogleWalletMessage,
  googleWalletId,
  googleWalletIssuerId,
  patchGoogleWallet,
  saveToGoogleWalletUrl,
  upsertGoogleWallet,
} from './client.server';
import {encodeCrewCardPayload} from '../../utils/decodePayload';
import {
  byteArrayToString,
  formatLastValidDay,
  formatSerial,
  kultEpochOfDate,
} from '../../utils/cardUtils';

/**
 * CrewCards in Google Wallet: one generic class (`yarn wallet:google:sync`)
 * and one object per GOOGLE_WALLET CrewCard, id `<issuer>.<CrewCard.id>`, so
 * it never needs storing. The object is created when its holder opens the add
 * link (googleWalletPass.ts) and kept up to date by crewCardPass.server.ts
 * like the Apple pass. Nothing records whether it was saved: updates go to
 * every live Google card and a missing object is skipped.
 *
 * The content mirrors the Apple pass: the same snapshot (`walletPass`), the
 * labels from the Apple template, and over Smart Tap the same NFC payload the
 * Apple pass sends over VAS, so the terminals handle both alike.
 */
const CLASS_ID = 'crewcard';

// Google fetches images itself, so they come from production.
const LOGO_URL = 'https://www.kulturspektakel.de/logos/logo.png';

/** The Apple template's label for a field `key`, so both passes match. */
function label(key: string): string {
  const style = appleTemplate.generic as Record<
    string,
    Array<{key: string; label?: string}>
  >;
  const field = Object.values(style)
    .flat()
    .find((f) => f.key === key);
  if (!field?.label) {
    throw new Error(`CrewCard template has no label for ${key}`);
  }
  return field.label;
}

const localizedString = (value: string) => ({
  defaultValue: {language: 'de', value},
});

const textModule = (id: string) => `object.textModulesData['${id}']` as const;

export function crewCardGoogleWalletClass() {
  return {
    id: googleWalletId(CLASS_ID),
    // Smart Tap: the issuer redeems its own passes (Collector ID 68098904,
    // terraform/production.tf).
    enableSmartTap: true,
    redemptionIssuers: [googleWalletIssuerId()],
    // Like Apple's `sharingProhibited`: a forwarded add link can't put the
    // card into someone else's account.
    multipleDevicesAndHoldersAllowedStatus: 'ONE_USER_ALL_DEVICES',
    classTemplateInfo: {
      cardTemplateOverride: {
        // The row under the name, like the Apple pass's secondary fields.
        cardRowTemplateInfos: [
          {
            threeItems: {
              startItem: {
                firstValue: {fields: [{fieldPath: textModule('bookings')}]},
              },
              middleItem: {
                firstValue: {fields: [{fieldPath: textModule('badges')}]},
              },
              endItem: {
                firstValue: {fields: [{fieldPath: textModule('validUntil')}]},
              },
            },
          },
        ],
      },
    },
  };
}

export type GoogleCrewCard = {
  id: string;
  serial: Uint8Array;
  validUntil: Date;
  suspendedAt: Date | null;
};

const euros = new Intl.NumberFormat('de-DE', {
  style: 'currency',
  currency: 'EUR',
});

export function crewCardGoogleWalletObjectId(cardId: string): string {
  return googleWalletId(cardId);
}

/** The card's object: the card itself plus the `walletPass` snapshot. */
export function crewCardGoogleWalletObject(
  card: GoogleCrewCard,
  fields: WalletPassFields,
) {
  const payload = encodeCrewCardPayload(
    card.serial,
    kultEpochOfDate(card.validUntil),
  );
  const status = fields.privileged ? 'BONBUDE' : 'CREW';
  return {
    id: crewCardGoogleWalletObjectId(card.id),
    classId: googleWalletId(CLASS_ID),
    // Suspended (lost, replaced): Wallet shows it as no longer valid.
    state: card.suspendedAt ? 'INACTIVE' : 'ACTIVE',
    validTimeInterval: {end: {date: card.validUntil.toISOString()}},
    smartTapRedemptionValue: payload,
    hexBackgroundColor: '#e41339',
    logo: {
      sourceUri: {uri: LOGO_URL},
      contentDescription: localizedString('Kulturspektakel'),
    },
    cardTitle: localizedString(appleTemplate.description),
    subheader: localizedString(`${fields.eventId.toUpperCase()} · ${status}`),
    header: localizedString(fields.holderName),
    textModulesData: [
      {
        id: 'bookings',
        header: label('bookings'),
        body: euros.format(fields.bookingsTotal / 100),
      },
      {id: 'badges', header: label('badges'), body: String(fields.badges)},
      {
        id: 'validUntil',
        header: label('validUntil'),
        body: formatLastValidDay(card.validUntil),
      },
      {id: 'message', header: label('message'), body: fields.message ?? '–'},
      {
        id: 'cardId',
        header: label('cardId'),
        body: formatSerial(byteArrayToString(card.serial)),
      },
    ],
    // Like the Apple pass's featured action.
    linksModuleData: {
      uris: [
        {
          id: 'card-page',
          uri: `https://kult.cash/$c/${payload}`,
          description: 'Deine CrewCard',
        },
      ],
    },
  };
}

/**
 * Creates or replaces the card's object and returns the link that saves it.
 * The link only references the object, which keeps it short.
 */
export async function saveCrewCardToGoogleWallet(
  card: GoogleCrewCard,
  fields: WalletPassFields,
): Promise<string> {
  const object = crewCardGoogleWalletObject(card, fields);
  await upsertGoogleWallet('genericObject', object);
  return saveToGoogleWalletUrl({
    genericObjects: [{id: object.id, classId: object.classId}],
  });
}

/**
 * Brings a saved card's object up to date after its snapshot changed; a new
 * message also notifies, like the Apple pass's `changeMessage`. An object that
 * was never created is left alone.
 */
export async function updateCrewCardGoogleWallet(
  card: GoogleCrewCard,
  fields: WalletPassFields,
  {messageChanged}: {messageChanged: boolean},
): Promise<void> {
  const object = crewCardGoogleWalletObject(card, fields);
  if ((await patchGoogleWallet('genericObject', object)) === 'missing') {
    return;
  }
  if (messageChanged && fields.message) {
    await addGoogleWalletMessage('genericObject', object.id, {
      id: randomUUID(),
      header: label('message'),
      body: fields.message,
      notify: true,
    });
  }
}

/** Marks a suspended card's object as no longer valid, if it exists. */
export async function voidCrewCardGoogleWallet(cardId: string): Promise<void> {
  await patchGoogleWallet('genericObject', {
    id: crewCardGoogleWalletObjectId(cardId),
    state: 'INACTIVE',
  });
}
