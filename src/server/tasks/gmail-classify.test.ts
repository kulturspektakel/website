import {Readable} from 'node:stream';
import {beforeEach, describe, expect, test, vi} from 'vitest';

const {slackApiRequest} = vi.hoisted(() => ({slackApiRequest: vi.fn()}));
const {enqueueGcpTask} = vi.hoisted(() => ({enqueueGcpTask: vi.fn()}));
const {gmailClient} = vi.hoisted(() => ({gmailClient: vi.fn()}));
const {classifyMessage} = vi.hoisted(() => ({classifyMessage: vi.fn()}));
const {moves} = vi.hoisted(() => ({moves: {} as Record<string, string>}));
const {headers} = vi.hoisted(() => ({
  headers: {} as Record<string, string>,
}));

const INFO = 'info@kulturspektakel.de';
const BOOKING = 'booking@kulturspektakel.de';

const {dbInsert} = vi.hoisted(() => ({dbInsert: vi.fn()}));
vi.mock('../../server/db.server', () => ({
  db: {
    insert: () => ({
      values: (v: unknown) => ({
        onConflictDoNothing: () => ({returning: async () => dbInsert(v)}),
      }),
    }),
    delete: () => ({where: vi.fn()}),
  },
}));
vi.mock('../../server/slack.server', () => ({slackApiRequest}));
vi.mock('../../server/enqueueGcpTask.server', () => ({enqueueGcpTask}));
vi.mock('../../server/mailClassifier.server', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  classifyMessage,
}));
vi.mock('../../server/gmail.server', () => ({
  gmailClient,
  // Only booking + actionRequired are mapped: the other labels must be skipped.
  GMAIL_LABELS: {
    [INFO]: {
      booking: 'Kultbot/Booking',
      actionRequired: 'Kultbot/ActionRequired',
    },
  },
  GMAIL_MODIFY_SCOPE: [],
  GMAIL_MOVE_SOURCE: INFO,
  GMAIL_MOVES: moves,
  GMAIL_REMINDERS: {
    [INFO]: {
      channel: 'C-INFO',
      reminderInDays: [3],
      remindOnlyIfActionRequired: true,
    },
    [BOOKING]: {channel: 'C-BOOKING', reminderInDays: [3]},
  },
  gmailLabelIds: async () =>
    new Map([
      ['Kultbot/Booking', 'L_BOOKING'],
      ['Kultbot/ActionRequired', 'L_ACTION'],
    ]),
  getHeaderField: (_: unknown, field: string) => headers[field] ?? null,
  slackAttachment: () => ({}),
}));

const {handleGmailClassify} = await import('./gmail-classify');

const probabilities = (p: Partial<Record<string, number>>) => ({
  booking: 0,
  bewerbung: 0,
  verleih: 0,
  newsletter: 0,
  actionRequired: 0,
  ...p,
});

function fakeGmail(threadSize = 1) {
  return {
    users: {
      messages: {
        get: vi
          .fn()
          .mockResolvedValue({data: {id: 'm1', threadId: 't1', raw: 'cmF3'}}),
        modify: vi.fn(),
        list: vi.fn().mockResolvedValue({data: {}}),
        insert: vi.fn().mockResolvedValue({data: {id: 'copy1'}}),
        trash: vi.fn(),
      },
      threads: {
        get: vi.fn().mockResolvedValue({
          data: {
            messages: Array.from({length: threadSize}, (_, i) => ({
              id: `m${i + 1}`,
            })),
          },
        }),
      },
    },
  };
}

const run = (account = INFO) =>
  handleGmailClassify(
    new Request('https://example.test/x', {
      method: 'POST',
      body: JSON.stringify({account, messageId: 'm1'}),
      headers: {'content-type': 'application/json'},
    }),
  );

beforeEach(() => {
  vi.clearAllMocks();
  dbInsert.mockImplementation((v) => [v]);
  for (const key of Object.keys(moves)) delete moves[key];
  for (const key of Object.keys(headers)) delete headers[key];
});

describe('handleGmailClassify', () => {
  test('applies only mapped labels, notifies, and reminds for actionRequired', async () => {
    const gmail = fakeGmail();
    gmailClient.mockResolvedValue(gmail);
    // newsletter is decided but not mapped for info@ → not applied.
    classifyMessage.mockResolvedValue(
      probabilities({booking: 0.9, actionRequired: 0.8, newsletter: 0.9}),
    );

    await run();

    expect(gmail.users.messages.modify).toHaveBeenCalledWith(
      expect.objectContaining({
        requestBody: {addLabelIds: ['L_BOOKING', 'L_ACTION']},
      }),
    );
    expect(slackApiRequest).toHaveBeenCalledWith(
      'chat.postMessage',
      expect.objectContaining({channel: 'C-INFO'}),
    );
    expect(enqueueGcpTask).toHaveBeenCalledWith(
      'gmail-reminder',
      {account: INFO, messageId: 'm1', requireLabelId: 'L_ACTION'},
      expect.anything(),
    );
  });

  test('no reminder without actionRequired when remindOnlyIfActionRequired', async () => {
    gmailClient.mockResolvedValue(fakeGmail());
    classifyMessage.mockResolvedValue(probabilities({booking: 0.9}));

    await run();

    expect(slackApiRequest).toHaveBeenCalled();
    expect(enqueueGcpTask).not.toHaveBeenCalled();
  });

  test('moves a new thread (no Slack here), but never a reply', async () => {
    moves.booking = BOOKING;
    headers['message-id'] = '<abc@example.com>';
    classifyMessage.mockResolvedValue(probabilities({booking: 0.9}));

    const source = fakeGmail(1);
    const target = fakeGmail();
    gmailClient.mockImplementation(async (account: string) =>
      account === BOOKING ? target : source,
    );
    await run();
    expect(target.users.messages.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        media: expect.objectContaining({body: expect.any(Readable)}),
      }),
    );
    expect(source.users.messages.trash).toHaveBeenCalledWith({
      userId: 'me',
      id: 'm1',
    });
    expect(slackApiRequest).not.toHaveBeenCalled();
    // The copy is processed as new mail in the target inbox.
    expect(enqueueGcpTask).toHaveBeenCalledWith('gmail-classify', {
      account: BOOKING,
      messageId: 'copy1',
      skipMove: true,
    });

    vi.clearAllMocks();
    const reply = fakeGmail(2);
    gmailClient.mockResolvedValue(reply);
    await run();
    expect(reply.users.messages.insert).not.toHaveBeenCalled();
    expect(reply.users.messages.trash).not.toHaveBeenCalled();
    expect(slackApiRequest).toHaveBeenCalled();

    // Reply headers pointing at a mail this inbox has: a reply, even if
    // Gmail didn't thread it.
    headers['in-reply-to'] = '<earlier@example.com>';
    const known = fakeGmail(1);
    known.users.messages.list.mockResolvedValue({data: {messages: [{}]}});
    gmailClient.mockResolvedValue(known);
    await run();
    expect(known.users.messages.list).toHaveBeenCalledWith(
      expect.objectContaining({q: 'rfc822msgid:earlier@example.com'}),
    );
    expect(known.users.messages.insert).not.toHaveBeenCalled();
    expect(known.users.messages.trash).not.toHaveBeenCalled();
  });

  test('moves a "follow-up" whose referenced mail never reached this inbox', async () => {
    moves.booking = BOOKING;
    headers['message-id'] = '<abc@example.com>';
    headers['in-reply-to'] = '<own-earlier-pitch@example.com>';
    classifyMessage.mockResolvedValue(probabilities({booking: 0.9}));

    const source = fakeGmail(1);
    const target = fakeGmail();
    gmailClient.mockImplementation(async (account: string) =>
      account === BOOKING ? target : source,
    );
    await run();
    expect(target.users.messages.insert).toHaveBeenCalled();
    expect(source.users.messages.trash).toHaveBeenCalled();
  });
});
