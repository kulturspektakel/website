import {beforeEach, describe, expect, test, vi} from 'vitest';

const {db, updates, inserts} = await vi.hoisted(async () =>
  (await import('../../../test/dbMock')).dbMock(),
);
const {fetchUser, sendMessage, conversationMembers, postResponseUrl} =
  vi.hoisted(() => ({
    fetchUser: vi.fn(),
    sendMessage: vi.fn(),
    conversationMembers: vi.fn(),
    postResponseUrl: vi.fn(),
  }));
const {voidCrewCardGoogleWallet} = vi.hoisted(() => ({
  voidCrewCardGoogleWallet: vi.fn(),
}));

vi.mock('../db.server', () => ({db}));
vi.mock('../slack.server', () => ({
  fetchUser,
  sendMessage,
  conversationMembers,
  postResponseUrl,
}));
vi.mock('../upsertViewer.server', () => ({
  upsertViewer: vi.fn().mockResolvedValue({id: 'U1'}),
}));
vi.mock('../appleWallet/pass.server', () => ({
  isAppleWalletConfigured: () => true,
}));
vi.mock('../googleWallet/client.server', () => ({
  isGoogleWalletConfigured: () => true,
}));
vi.mock('../googleWallet/crewCard.server', () => ({voidCrewCardGoogleWallet}));

const {handleCrewCardCommand, handleCrewCardWalletChoice} =
  await import('./crewCard');

const choose = (cardType: 'APPLE_WALLET' | 'GOOGLE_WALLET') =>
  handleCrewCardWalletChoice({
    userId: 'U1',
    cardType,
    responseUrl: 'https://slack/response',
  });

/** The text the choice replaced the `/crewcard` reply with. */
const replyText = () => {
  expect(postResponseUrl).toHaveBeenCalledWith(
    'https://slack/response',
    expect.objectContaining({replace_original: 'true'}),
  );
  return postResponseUrl.mock.calls[0][1].text as string;
};

const holder = {id: 'h1', viewerId: 'U1', pageToken: 'page-token'};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('CONTACTLESS_SALT', 'salt');
  fetchUser.mockResolvedValue({id: 'U1'});
  sendMessage.mockResolvedValue(undefined);
  conversationMembers.mockResolvedValue([]);
  postResponseUrl.mockResolvedValue(undefined);
  updates.mockResolvedValue([]);
});

describe('/crewcard', () => {
  test('offers both wallets and issues nothing', async () => {
    const {blocks} = await (await handleCrewCardCommand()).json();
    expect(
      blocks[1].elements.map((e: {action_id: string}) => e.action_id),
    ).toEqual(['crewcard-wallet-apple', 'crewcard-wallet-google']);
    expect(inserts).not.toHaveBeenCalled();
  });

  test('a live wallet card of the picked type gets a new link, nothing is issued', async () => {
    db.query.crewCardHolder.findFirst.mockResolvedValueOnce({
      ...holder,
      crewCards: [{id: 'card-1', validUntil: new Date('2030-01-01')}],
    });

    await choose('APPLE_WALLET');
    const text = replyText();
    expect(text).toMatch(
      /<https:\/\/www\.kulturspektakel\.de\/crewcard\/page-token\?pass=[^|>]+\|Zu Apple Wallet hinzufügen>/,
    );
    expect(inserts).not.toHaveBeenCalled();
    expect(text).not.toContain('Wichtige Info');
    expect(updates).not.toHaveBeenCalled();
  });

  test('picking Google issues a Google card, replacing only the Google one', async () => {
    // An expired card isn't returned (validUntil > now in the query).
    db.query.crewCardHolder.findFirst
      .mockResolvedValueOnce({...holder, crewCards: []})
      .mockResolvedValueOnce(holder);
    db.query.event.findFirst.mockResolvedValueOnce({
      id: 'kult',
      name: 'Kult',
      start: new Date(Date.now() + 100 * 86_400_000),
      end: new Date(Date.now() + 102 * 86_400_000),
    });
    // The expired live Google card is replaced.
    updates.mockResolvedValueOnce([{id: 'old', cardType: 'GOOGLE_WALLET'}]);
    inserts.mockResolvedValueOnce([
      {
        id: 'card-2',
        serial: Buffer.from('A2000000000002', 'hex'),
        validUntil: new Date('2030-01-01'),
      },
    ]);

    await choose('GOOGLE_WALLET');
    // No PassKit token: that's Apple's web service.
    expect(inserts).toHaveBeenCalledWith(
      'CrewCard',
      expect.objectContaining({
        cardType: 'GOOGLE_WALLET',
        holderId: 'h1',
        walletAuthToken: undefined,
      }),
    );
    // Google card ids start with A2 (Apple's with A1).
    const [, inserted] = inserts.mock.calls.find(([t]) => t === 'CrewCard')!;
    expect(inserted.serial[0]).toBe(0xa2);
    // Only the holder's Google card is suspended: holder + type in the filter.
    expect(updates).toHaveBeenCalledWith(
      'CrewCard',
      expect.objectContaining({suspendedReason: 'replaced'}),
      ['h1', 'GOOGLE_WALLET'],
    );
    expect(voidCrewCardGoogleWallet).toHaveBeenCalledWith('old');
    const text = replyText();
    expect(text).toMatch(
      /<https:\/\/www\.kulturspektakel\.de\/api\/crewcard\/wallet\/google\/[^|>]+\|Zu Google Wallet hinzufügen>/,
    );
    expect(text).toContain(
      'Deine bisherige Google-Wallet-CrewCard wurde deaktiviert',
    );
    // The CrewCard info comes with a new pass, in Slack mrkdwn.
    expect(text).toContain('*Wichtige Info*\n');
  });
});
