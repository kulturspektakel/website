import {beforeEach, describe, expect, test, vi} from 'vitest';

const {slackApiRequest} = vi.hoisted(() => ({slackApiRequest: vi.fn()}));

vi.mock('../../server/slack.server', () => ({slackApiRequest}));

const {handleCrewCardEnrolled} = await import('./crew-card-enrolled');

beforeEach(() => {
  vi.clearAllMocks();
  slackApiRequest.mockResolvedValue({ok: true});
});

describe('handleCrewCardEnrolled', () => {
  test('posts an activation message to #crewcards with an assign button', async () => {
    await handleCrewCardEnrolled({
      crewCardId: [0xab, 0x01, 0xff],
      // 1 day is subtracted, in Europe/Berlin — should read as the 14th.
      validUntil: '2026-08-15T00:00:00.000Z',
    });

    expect(slackApiRequest).toHaveBeenCalledTimes(1);
    const [endpoint, body] = slackApiRequest.mock.calls[0];
    expect(endpoint).toBe('chat.postMessage');
    expect(body.channel).toBe('C0965QS6763');
    expect(body.text).toBe('CrewCard AB:01:FF wurde aktiviert');
    expect(body.blocks[0].text.text).toContain('AB:01:FF');
    expect(body.blocks[0].text.text).toContain('14.08.2026');
    expect(body.blocks[1].elements[0]).toMatchObject({
      action_id: 'assign-crew-card-modal',
      value: 'AB:01:FF',
    });
  });
});
