import {PKPass} from 'passkit-generator';
import template from './EdekaCard.pkpasstemplate/pass.json';
import {APPLE_WWDR_G4} from './certificates';
import {APPLE_TEAM_ID, CREW_PASS} from './pass.server';

/**
 * The EDEKA Stockdorf Vereinskarte: one static store card everyone shares (the
 * club's EAN-13 is drawn into strip.png, because Wallet can't render EAN-13
 * itself). The design is EdekaCard.pkpasstemplate, editable in Pass Designer.
 *
 * Signed with the CrewCard's Pass Type ID, so it needs no certificate of its
 * own. It has no web service and no serial of the CrewCard kind (those are
 * hex), so the two never meet.
 */
const SERIAL_NUMBER = 'edeka-stockdorf-vereinskarte';

const templateImages = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>('./EdekaCard.pkpasstemplate/*.png', {
      eager: true,
      query: '?inline',
      import: 'default',
    }),
    // Vite's `?inline` imports are data URLs.
  ).map(([path, dataUrl]) => [
    path.split('/').pop()!,
    Buffer.from(dataUrl.split(',')[1], 'base64'),
  ]),
);

export function edekaPassJson() {
  return {
    ...template,
    passTypeIdentifier: CREW_PASS.passTypeIdentifier,
    teamIdentifier: APPLE_TEAM_ID,
    // Fixed: downloading it again replaces the installed pass.
    serialNumber: SERIAL_NUMBER,
  };
}

export function buildEdekaPass(): Buffer | null {
  const signerKey = CREW_PASS.privateKey();
  if (!signerKey) {
    return null;
  }
  return new PKPass(
    {
      ...templateImages,
      'pass.json': Buffer.from(JSON.stringify(edekaPassJson())),
    },
    {wwdr: APPLE_WWDR_G4, signerCert: CREW_PASS.certificate, signerKey},
  ).getAsBuffer();
}
