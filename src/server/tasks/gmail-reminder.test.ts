import {beforeEach, describe, expect, test, vi} from 'vitest';

const {slackApiRequest} = vi.hoisted(() => ({slackApiRequest: vi.fn()}));
const {gmailClient} = vi.hoisted(() => ({gmailClient: vi.fn()}));
const {db, deletes} = await vi.hoisted(async () =>
  (await import('../../../test/dbMock')).dbMock(),
);

const ACCOUNT = 'booking@kulturspektakel.de';
const MID = 'm1';

vi.mock('../../server/slack.server', () => ({slackApiRequest}));
vi.mock('../../server/db.server', () => ({db}));
vi.mock('../../server/gmail.server', () => ({
  gmailClient,
  GMAIL_REMINDERS: {
    [ACCOUNT]: {channel: 'C-TEST', reminderInDays: [3]},
  },
  parseInternalDate: () => new Date('2026-01-01T00:00:00Z'),
  slackAttachment: () => ({}),
}));

const {handleGmailReminder} = await import('./gmail-reminder');

function reminderPayload(account: string, messageId: string) {
  return {account, messageId};
}

function fakeGmail(
  opts: {
    message?: {labelIds?: string[]; threadId?: string} | null;
    threadLatestMessageId?: string;
  } = {},
) {
  return {
    users: {
      messages: {
        get: vi
          .fn()
          .mockResolvedValue(opts.message ? {data: opts.message} : null),
      },
      threads: {
        get: vi.fn().mockResolvedValue({
          data: {
            messages: opts.threadLatestMessageId
              ? [{id: opts.threadLatestMessageId}]
              : [],
          },
        }),
      },
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('handleGmailReminder', () => {
  test('happy path: still unanswered → posts reminder to Slack', async () => {
    gmailClient.mockResolvedValueOnce(
      fakeGmail({
        message: {labelIds: ['INBOX'], threadId: 't1'},
        threadLatestMessageId: MID,
      }),
    );

    await handleGmailReminder(reminderPayload(ACCOUNT, MID));
    expect(deletes).toHaveBeenCalledWith('GmailReminders', [MID]);
    expect(slackApiRequest).toHaveBeenCalledWith(
      'chat.postMessage',
      expect.objectContaining({
        channel: 'C-TEST',
        text: expect.stringContaining(
          `unbeantwortet im Posteingang von ${ACCOUNT}`,
        ),
      }),
    );
  });

  test('still cleans up GmailReminders row when account is unknown', async () => {
    await handleGmailReminder(reminderPayload('unknown@example.test', MID));
    expect(deletes).toHaveBeenCalled();
    expect(gmailClient).not.toHaveBeenCalled();
    expect(slackApiRequest).not.toHaveBeenCalled();
  });

  test('message gone (Gmail get returns null) → no-op, no Slack', async () => {
    gmailClient.mockResolvedValueOnce(fakeGmail({message: null}));
    await handleGmailReminder(reminderPayload(ACCOUNT, MID));
    expect(slackApiRequest).not.toHaveBeenCalled();
  });

  test('message no longer in INBOX → no-op, no Slack', async () => {
    gmailClient.mockResolvedValueOnce(
      fakeGmail({message: {labelIds: ['IMPORTANT'], threadId: 't1'}}),
    );
    await handleGmailReminder(reminderPayload(ACCOUNT, MID));
    expect(slackApiRequest).not.toHaveBeenCalled();
  });

  test('someone replied (latest in thread != our messageId) → no-op, no Slack', async () => {
    gmailClient.mockResolvedValueOnce(
      fakeGmail({
        message: {labelIds: ['INBOX'], threadId: 't1'},
        threadLatestMessageId: 'm2-newer-reply',
      }),
    );
    await handleGmailReminder(reminderPayload(ACCOUNT, MID));
    expect(slackApiRequest).not.toHaveBeenCalled();
  });
});
