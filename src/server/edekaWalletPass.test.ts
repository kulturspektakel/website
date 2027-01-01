import forge from 'node-forge';
import {expect, test, vi} from 'vitest';
import {handleEdekaWalletPass} from './edekaWalletPass';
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
