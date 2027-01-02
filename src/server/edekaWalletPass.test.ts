import {createVerify} from 'node:crypto';
import forge from 'node-forge';
import {expect, test, vi} from 'vitest';
import {
  handleEdekaGoogleWallet,
  handleEdekaWalletPass,
} from './edekaWalletPass';
import {edekaPassJson} from './appleWallet/edekaPass.server';

test('serves the signed pass, or goes back to /edeka without a key', async () => {
  vi.stubEnv('APPLE_WALLET_CREW_PASS_PRIVATE_KEY', '');
  const noKey = await handleEdekaWalletPass();
  expect(noKey.status).toBe(302);
  expect(noKey.headers.get('Location')).toBe('/edeka');

  // A throwaway key: signing with one that doesn't match the certificate still
  // exercises the build.
  vi.stubEnv(
    'APPLE_WALLET_CREW_PASS_PRIVATE_KEY',
    forge.pki.privateKeyToPem(forge.pki.rsa.generateKeyPair(2048).privateKey),
  );
  const res = await handleEdekaWalletPass();
  expect(res.status).toBe(200);
  expect(res.headers.get('Content-Type')).toBe('application/vnd.apple.pkpass');
  const zip = Buffer.from(await res.arrayBuffer());
  expect(zip.subarray(0, 2).toString()).toBe('PK');
  // The barcode lives in the strip image.
  expect(zip.includes('strip@3x.png')).toBe(true);
});

test('the pass is signed as the CrewCard pass type and knows the store', () => {
  const json = edekaPassJson();
  expect(json.passTypeIdentifier).toBe('pass.de.kulturspektakel.crew');
  expect(json.teamIdentifier).toBe('S279DHCCVB');
  expect(json.locations[0]).toMatchObject({
    latitude: 48.0873751,
    longitude: 11.4057043,
  });
});

test('Google Wallet: a signed save link for the shared object, or back to /edeka', async () => {
  vi.stubEnv('GOOGLE_WALLET_ISSUER_ID', '');
  expect((await handleEdekaGoogleWallet()).headers.get('Location')).toBe(
    '/edeka',
  );

  const keys = forge.pki.rsa.generateKeyPair(2048);
  vi.stubEnv('GOOGLE_WALLET_ISSUER_ID', '3388000000012345678');
  vi.stubEnv(
    'GOOGLE_WALLET_SERVICE_ACCOUNT_KEY_JSON',
    JSON.stringify({
      client_email: 'google-wallet@example.iam.gserviceaccount.com',
      private_key: forge.pki.privateKeyToPem(keys.privateKey),
    }),
  );
  const location = (await handleEdekaGoogleWallet()).headers.get('Location')!;
  expect(location).toMatch(/^https:\/\/pay\.google\.com\/gp\/v\/save\//);

  const [header, claims, signature] = location.split('/').pop()!.split('.');
  expect(
    createVerify('RSA-SHA256')
      .update(`${header}.${claims}`)
      .verify(forge.pki.publicKeyToPem(keys.publicKey), signature, 'base64url'),
  ).toBe(true);
  expect(JSON.parse(Buffer.from(claims, 'base64url').toString())).toMatchObject(
    {
      iss: 'google-wallet@example.iam.gserviceaccount.com',
      aud: 'google',
      typ: 'savetowallet',
      payload: {
        loyaltyObjects: [
          {
            id: '3388000000012345678.edeka-stockdorf-vereinskarte',
            classId: '3388000000012345678.edeka-stockdorf-vereinskarte',
          },
        ],
      },
    },
  );
});
