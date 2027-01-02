import {eq} from 'drizzle-orm';
import {db} from './db.server';
import {crewCard} from './db/schema';
import {isGoogleWalletConfigured} from './googleWallet/client.server';
import {saveCrewCardToGoogleWallet} from './googleWallet/crewCard.server';
import {refreshCrewCardPass} from './crewCardPass.server';
import {verifyPassDownloadToken} from './crewCardPassToken.server';
import {CrewCardType} from '../utils/enums';

/**
 * GET /api/crewcard/wallet/google/<token>: adds a Google Wallet CrewCard, the
 * link the `/crewcard` reply gives after picking Google Wallet. The token
 * (crewCardPassToken.server.ts) is valid for a few minutes.
 *
 * For a valid token of a live GOOGLE_WALLET card it creates (or refreshes) the
 * card's Wallet object and redirects to Google's save page. Anything else
 * redirects to the holder page (or the home page if the token says nothing),
 * like the Apple route. Once saved, the pass updates through the Wallet API
 * (crewCardPass.server.ts), which needs no token.
 */
export async function handleGoogleWalletPass(token: string): Promise<Response> {
  const redirectTo = (location: string) =>
    new Response(null, {
      status: 302,
      headers: {Location: location, 'Cache-Control': 'no-store'},
    });

  const cardId = verifyPassDownloadToken(token);
  if (!cardId) {
    return redirectTo('/');
  }
  const card = await db.query.crewCard.findFirst({
    where: eq(crewCard.id, cardId),
    columns: {
      id: true,
      serial: true,
      cardType: true,
      validUntil: true,
      suspendedAt: true,
    },
    with: {holder: {columns: {pageToken: true}}},
  });
  if (!card) {
    return redirectTo('/');
  }
  const holderPage = redirectTo(`/crewcard/${card.holder.pageToken}`);
  if (
    !isGoogleWalletConfigured() ||
    card.cardType !== CrewCardType.GOOGLE_WALLET ||
    card.suspendedAt
  ) {
    return holderPage;
  }

  // Creates the snapshot on the first click.
  const fields = await refreshCrewCardPass(card.id);
  if (!fields) {
    return holderPage;
  }
  return redirectTo(await saveCrewCardToGoogleWallet(card, fields));
}
