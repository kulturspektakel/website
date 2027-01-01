import {buildEdekaPass} from './appleWallet/edekaPass.server';

/**
 * GET /api/edeka/wallet/apple: the EDEKA Vereinskarte for Apple Wallet, linked
 * from /edeka. The same pass for everyone, so the CDN may cache it. Without
 * the signing key (e.g. locally) it goes back to the page.
 */
export async function handleEdekaWalletPass(): Promise<Response> {
  const pass = buildEdekaPass();
  if (!pass) {
    return new Response(null, {
      status: 302,
      headers: {Location: '/edeka', 'Cache-Control': 'no-store'},
    });
  }
  return new Response(new Uint8Array(pass), {
    headers: {
      'Content-Type': 'application/vnd.apple.pkpass',
      'Content-Disposition':
        'attachment; filename="EDEKA-Vereinskarte.pkpass"',
      'Cache-Control': 'public, max-age=3600, s-maxage=86400',
    },
  });
}
