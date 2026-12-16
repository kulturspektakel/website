import {eq} from 'drizzle-orm';
import {db} from '../../server/db.server';
import {nonce as nonceTable} from '../../server/db/schema';

export type NonceInvalidatePayload = {nonce: string};

/**
 * Delayed cleanup of a `Nonce` row at its `expiresAt`. The nonce is normally
 * single-use (consumed by `https://api.kulturspektakel.de/saml/login`); this
 * just removes the row whether or not it was consumed.
 */
export async function handleNonceInvalidate({
  nonce,
}: NonceInvalidatePayload): Promise<void> {
  // A no-op if the nonce was already consumed.
  await db.delete(nonceTable).where(eq(nonceTable.nonce, nonce));
}
