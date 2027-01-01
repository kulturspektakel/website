import {buildEdekaPass} from './appleWallet/edekaPass.server';
import {isGoogleWalletConfigured} from './googleWallet/client.server';
import {edekaSaveToGoogleWalletUrl} from './googleWallet/edekaCard.server';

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
      'Content-Disposition': 'attachment; filename="EDEKA-Vereinskarte.pkpass"',
      'Cache-Control': 'public, max-age=3600, s-maxage=86400',
    },
  });
}

/**
 * GET /api/edeka/wallet/google: redirects to the card's "Save to Google
 * Wallet" link. The object is created by `yarn wallet:google:sync`; until
 * Google Wallet is configured it goes back to the page.
 */
export async function handleEdekaGoogleWallet(): Promise<Response> {
  const configured = isGoogleWalletConfigured();
  return new Response(null, {
    status: 302,
    headers: {
      Location: configured ? edekaSaveToGoogleWalletUrl() : '/edeka',
      'Cache-Control': configured ? 'public, max-age=3600' : 'no-store',
    },
  });
}
