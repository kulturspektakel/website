import appleTemplate from '../appleWallet/EdekaCard.pkpasstemplate/pass.json';
import {googleWalletId, saveToGoogleWalletUrl} from './client.server';

/**
 * The EDEKA Stockdorf Vereinskarte for Google Wallet: one loyalty class and
 * one object that everyone saves (`MULTIPLE_HOLDERS`), like the Apple pass.
 * `yarn wallet:google:sync` creates or updates both at Google; the save link
 * only references the object.
 */
export const EDEKA_VEREINSKARTE_EAN = '9941003051075';

const ID = 'edeka-stockdorf-vereinskarte';

// Google fetches images itself, so they come from production.
const LOGO_URL = 'https://www.kulturspektakel.de/edeka/google-wallet-logo.png';

export function edekaGoogleWalletClass() {
  return {
    id: googleWalletId(ID),
    issuerName: 'Kulturspektakel',
    programName: 'EDEKA Vereinskarte',
    programLogo: {
      sourceUri: {uri: LOGO_URL},
      contentDescription: {
        defaultValue: {language: 'de', value: 'EDEKA Logo'},
      },
    },
    hexBackgroundColor: '#0050a0',
    countryCode: 'DE',
    // Google approves it automatically.
    reviewStatus: 'UNDER_REVIEW',
    multipleDevicesAndHoldersAllowedStatus: 'MULTIPLE_HOLDERS',
    // The store, shared with the Apple pass.
    merchantLocations: appleTemplate.locations.map(({latitude, longitude}) => ({
      latitude,
      longitude,
    })),
    textModulesData: [
      {
        id: 'donation',
        header: 'Vereinskarte',
        body: '1 % deines Einkaufs geht ans Kulturspektakel. EDEKA Stefan Alex zahlt es, dich kostet es nichts.',
      },
      {
        id: 'address',
        header: 'Markt',
        body: 'EDEKA Stefan Alex, Gautinger Straße 23, 82131 Stockdorf',
      },
    ],
    linksModuleData: {
      uris: [
        {
          id: 'info',
          uri: 'https://www.kulturspektakel.de/edeka',
          description: 'Mehr Infos',
        },
      ],
    },
  };
}

export function edekaGoogleWalletObject() {
  return {
    id: googleWalletId(ID),
    classId: googleWalletId(ID),
    state: 'ACTIVE',
    barcode: {
      type: 'EAN_13',
      value: EDEKA_VEREINSKARTE_EAN,
      alternateText: EDEKA_VEREINSKARTE_EAN,
    },
  };
}

export function edekaSaveToGoogleWalletUrl(): string {
  const {id, classId} = edekaGoogleWalletObject();
  return saveToGoogleWalletUrl({loyaltyObjects: [{id, classId}]});
}
