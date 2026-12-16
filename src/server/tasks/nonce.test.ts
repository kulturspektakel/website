import {beforeEach, describe, expect, test, vi} from 'vitest';

const {slackApiRequest} = vi.hoisted(() => ({slackApiRequest: vi.fn()}));
const {upsertViewer} = vi.hoisted(() => ({upsertViewer: vi.fn()}));
const {db, updates, deletes} = await vi.hoisted(async () =>
  (await import('../../../test/dbMock')).dbMock(),
);

vi.mock('../../server/slack.server', () => ({slackApiRequest}));
vi.mock('../../server/upsertViewer.server', () => ({upsertViewer}));
vi.mock('../../server/db.server', () => ({db}));

const {handleCreateNonceRequest} = await import('./create-nonce-request');
const {handleNonceRequestInvalidate} =
  await import('./nonce-request-invalidate');
const {handleNonceInvalidate} = await import('./nonce-invalidate');

beforeEach(() => {
  vi.clearAllMocks();
});

describe('handleCreateNonceRequest', () => {
  const id = '00000000-0000-0000-0000-000000000001';
  const email = 'user@example.test';
  const slackId = 'U0SLACK';

  test('looks up Slack user, upserts viewer, links NonceRequest, sends DM', async () => {
    const slackUser = {id: slackId, profile: {real_name: 'Test User'}};
    slackApiRequest
      .mockResolvedValueOnce({ok: true, user: slackUser}) // users.lookupByEmail
      .mockResolvedValueOnce({ok: true}); // chat.postMessage
    upsertViewer.mockResolvedValueOnce({id: slackId});

    await handleCreateNonceRequest({id, email});
    expect(slackApiRequest).toHaveBeenNthCalledWith(
      1,
      `users.lookupByEmail?email=${encodeURIComponent(email)}`,
      undefined,
      {allowError: true},
    );
    expect(upsertViewer).toHaveBeenCalledWith(slackUser);
    expect(updates).toHaveBeenCalledWith(
      'NonceRequest',
      {createdForId: slackId},
      [id],
    );
    // chat.postMessage with the approve/reject buttons referencing this id
    const [endpoint, body] = slackApiRequest.mock.calls[1];
    expect(endpoint).toBe('chat.postMessage');
    const actions = (body as any).blocks[1].elements;
    expect(actions[0]).toMatchObject({
      action_id: 'approve-nonce-request',
      value: id,
    });
    expect(actions[1]).toMatchObject({
      action_id: 'reject-nonce-request',
      value: id,
    });
  });

  test('no-op when no Slack user matches the email', async () => {
    slackApiRequest.mockResolvedValueOnce({
      ok: false,
      error: 'users_not_found',
    });

    await handleCreateNonceRequest({id, email});
    expect(upsertViewer).not.toHaveBeenCalled();
    expect(updates).not.toHaveBeenCalled();
    expect(slackApiRequest).toHaveBeenCalledTimes(1); // no DM sent
  });
});

describe('handleNonceRequestInvalidate', () => {
  test('deletes the row', async () => {
    await handleNonceRequestInvalidate({nonceRequestId: 'r-1'});
    expect(deletes).toHaveBeenCalledWith('NonceRequest', ['r-1']);
  });
});

describe('handleNonceInvalidate', () => {
  test('deletes the row', async () => {
    await handleNonceInvalidate({nonce: 'n-1'});
    expect(deletes).toHaveBeenCalledWith('Nonce', ['n-1']);
  });
});
