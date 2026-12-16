import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';
import {slackApiRequest} from './slack.server';
import {ApiError} from './apiError.server';

beforeEach(() => {
  vi.stubEnv('SLACK_BOT_TOKEN', 'xoxb-test');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ok: false, error: 'channel_not_found'})),
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('slackApiRequest', () => {
  test('throws ApiError(502) on an ok:false response', async () => {
    await expect(
      slackApiRequest('chat.postMessage', {channel: 'C1', text: 'hi'}),
    ).rejects.toThrow(ApiError);
  });

  test('returns the ok:false response with allowError', async () => {
    await expect(
      slackApiRequest('users.lookupByEmail?email=a%40b.c', undefined, {
        allowError: true,
      }),
    ).resolves.toEqual({ok: false, error: 'channel_not_found'});
  });
});
