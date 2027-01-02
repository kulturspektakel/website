import {createSign} from 'node:crypto';

/**
 * Google Wallet, shared by every pass type (the EDEKA card now, CrewCards
 * later).
 *
 * Google keeps the passes: a pass is a class (the design, shared) plus an
 * object (one card, referencing the class), both created through the REST API.
 * The user adds an object by opening a "Save to Google Wallet" link, a JWT
 * signed with the service account's key. Setup (issuer account, service
 * account, key) is in terraform/production.tf. Without it (e.g. before the
 * issuer account exists) the feature is off.
 */
const WALLET_API = 'https://walletobjects.googleapis.com/walletobjects/v1';
const WALLET_SCOPE = 'https://www.googleapis.com/auth/wallet_object.issuer';

type ServiceAccountKey = {client_email: string; private_key: string};

function serviceAccountKey(): ServiceAccountKey | null {
  const json = process.env.GOOGLE_WALLET_SERVICE_ACCOUNT_KEY_JSON;
  return json ? JSON.parse(json) : null;
}

export function isGoogleWalletConfigured(): boolean {
  return Boolean(process.env.GOOGLE_WALLET_ISSUER_ID && serviceAccountKey());
}

export function googleWalletIssuerId(): string {
  const issuerId = process.env.GOOGLE_WALLET_ISSUER_ID;
  if (!issuerId) {
    throw new Error('GOOGLE_WALLET_ISSUER_ID is not set');
  }
  return issuerId;
}

/** Class and object ids are `<issuer id>.<our id>`. */
export function googleWalletId(id: string): string {
  return `${googleWalletIssuerId()}.${id}`;
}

const base64url = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

/**
 * The "Save to Google Wallet" link for the given payload, e.g.
 * `{loyaltyObjects: [{id}]}` for an object that already exists. Referencing
 * existing objects keeps the JWT (and so the URL) short.
 */
export function saveToGoogleWalletUrl(
  payload: Record<string, Array<Record<string, unknown>>>,
): string {
  const key = serviceAccountKey();
  if (!key) {
    throw new Error('Google Wallet is not configured');
  }
  const unsigned = `${base64url({alg: 'RS256', typ: 'JWT'})}.${base64url({
    iss: key.client_email,
    aud: 'google',
    typ: 'savetowallet',
    iat: Math.floor(Date.now() / 1000),
    origins: ['www.kulturspektakel.de'],
    payload,
  })}`;
  const signature = createSign('RSA-SHA256')
    .update(unsigned)
    .sign(key.private_key, 'base64url');
  return `https://pay.google.com/gp/v/save/${unsigned}.${signature}`;
}

type WalletResource =
  'loyaltyClass' | 'loyaltyObject' | 'genericClass' | 'genericObject';

async function walletApi(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH',
  path: string,
  body?: unknown,
): Promise<Response> {
  const key = serviceAccountKey();
  if (!key) {
    throw new Error('Google Wallet is not configured');
  }
  // Lazy: only the sync script, CrewCard saves and pass updates call it.
  const {JWT} = await import('google-auth-library');
  const {token} = await new JWT({
    email: key.client_email,
    key: key.private_key,
    scopes: [WALLET_SCOPE],
  }).getAccessToken();
  return fetch(`${WALLET_API}/${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** Creates the class or object, or replaces it with `body` if it exists. */
export async function upsertGoogleWallet(
  resource: WalletResource,
  body: {id: string},
): Promise<'created' | 'updated'> {
  const existing = await walletApi(
    'GET',
    `${resource}/${encodeURIComponent(body.id)}`,
  );
  if (existing.status !== 404 && !existing.ok) {
    throw new Error(
      `GET ${resource} ${body.id}: ${existing.status} ${await existing.text()}`,
    );
  }
  const res =
    existing.status === 404
      ? await walletApi('POST', resource, body)
      : await walletApi(
          'PUT',
          `${resource}/${encodeURIComponent(body.id)}`,
          body,
        );
  if (!res.ok) {
    throw new Error(
      `Saving ${resource} ${body.id}: ${res.status} ${await res.text()}`,
    );
  }
  return existing.status === 404 ? 'created' : 'updated';
}

/**
 * Updates the fields in `body` of an existing object. `'missing'` if there's
 * none (e.g. a CrewCard whose pass was never saved), which callers may ignore.
 */
export async function patchGoogleWallet(
  resource: WalletResource,
  body: {id: string} & Record<string, unknown>,
): Promise<'updated' | 'missing'> {
  const res = await walletApi(
    'PATCH',
    `${resource}/${encodeURIComponent(body.id)}`,
    body,
  );
  if (res.status === 404) {
    return 'missing';
  }
  if (!res.ok) {
    throw new Error(
      `Patching ${resource} ${body.id}: ${res.status} ${await res.text()}`,
    );
  }
  return 'updated';
}

/**
 * Adds a message to an existing object. `notify` sends it as
 * `TEXT_AND_NOTIFY`, which also notifies the holder. Google allows 3 of those
 * per pass in 24 hours and rejects more with a `QuotaExceededException`
 * (https://developers.google.com/wallet/generic/use-cases/trigger-push-notifications);
 * the message is then added as plain `TEXT`, shown on the pass without
 * notifying (`'added-silently'`).
 */
export async function addGoogleWalletMessage(
  resource: WalletResource,
  objectId: string,
  message: {id: string; header: string; body: string; notify: boolean},
): Promise<'added' | 'added-silently' | 'missing'> {
  const add = (messageType: 'TEXT_AND_NOTIFY' | 'TEXT') =>
    walletApi(
      'POST',
      `${resource}/${encodeURIComponent(objectId)}/addMessage`,
      {
        message: {
          id: message.id,
          header: message.header,
          body: message.body,
          messageType,
        },
      },
    );

  let res = await add(message.notify ? 'TEXT_AND_NOTIFY' : 'TEXT');
  let fellBack = false;
  if (message.notify && !res.ok && res.status !== 404) {
    const error = await res.text();
    // Matched on the text: the docs name the exception, not its status.
    if (!/QuotaExceeded/i.test(error)) {
      throw new Error(
        `Adding a message to ${resource} ${objectId}: ${res.status} ${error}`,
      );
    }
    res = await add('TEXT');
    fellBack = true;
  }
  if (res.status === 404) {
    return 'missing';
  }
  if (!res.ok) {
    throw new Error(
      `Adding a message to ${resource} ${objectId}: ${res.status} ${await res.text()}`,
    );
  }
  return fellBack ? 'added-silently' : 'added';
}
