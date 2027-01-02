import {beforeEach, expect, test, vi} from 'vitest';

vi.mock('google-auth-library', () => ({
  JWT: class {
    getAccessToken = async () => ({token: 'token'});
  },
}));
const fetch = vi.fn();
vi.stubGlobal('fetch', fetch);

const {addGoogleWalletMessage} = await import('./client.server');

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv(
    'GOOGLE_WALLET_SERVICE_ACCOUNT_KEY_JSON',
    JSON.stringify({client_email: 'sa@test', private_key: 'key'}),
  );
});

test('over the notification quota, the message is added without notifying', async () => {
  fetch
    .mockResolvedValueOnce(
      new Response('{"error": {"message": "QuotaExceededException"}}', {
        status: 429,
      }),
    )
    .mockResolvedValueOnce(new Response('{}'));

  const result = await addGoogleWalletMessage('genericObject', '123.card', {
    id: 'm1',
    header: 'Neuigkeiten',
    body: 'Schichtplan ist online',
    notify: true,
  });

  expect(result).toBe('added-silently');
  const types = fetch.mock.calls.map(
    ([, init]) => JSON.parse(init.body).message.messageType,
  );
  expect(types).toEqual(['TEXT_AND_NOTIFY', 'TEXT']);
});
