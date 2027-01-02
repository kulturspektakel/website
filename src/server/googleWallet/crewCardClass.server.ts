import appleTemplate from '../appleWallet/CrewCard.pkpasstemplate/pass.json';
import {googleWalletId, googleWalletIssuerId} from './client.server';

/**
 * The Google Wallet CrewCard class, the design all CrewCard objects share
 * (crewCard.server.ts). Apart from the objects so `yarn wallet:google:sync`
 * can load it: the objects need cardUtils, which outside Vite can't load (it
 * imports the badges' SVGs).
 */
const CLASS_ID = 'crewcard';

export function crewCardGoogleWalletClassId(): string {
  return googleWalletId(CLASS_ID);
}

/** The Apple template's label for a field `key`, so both passes match. */
export function label(key: string): string {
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

const textModule = (id: string) => `object.textModulesData['${id}']` as const;

export function crewCardGoogleWalletClass() {
  return {
    id: crewCardGoogleWalletClassId(),
    // Smart Tap: the issuer redeems its own passes (Collector ID 68098904,
    // docs/crew-card-google-wallet-plan.md).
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
