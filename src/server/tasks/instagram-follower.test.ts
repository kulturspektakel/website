import {beforeEach, describe, expect, test, vi} from 'vitest';

const {db, query, updates} = await vi.hoisted(async () =>
  (await import('../../../test/dbMock')).dbMock(),
);

vi.mock('../../server/db.server', () => ({db}));

const {handleInstagramFollower} = await import('./instagram-follower');

function payload(id: string) {
  return {id};
}

/** Stub the Apify run-sync call with the dataset items it would return. */
function mockApify(items: unknown, init?: ResponseInit) {
  const fetchMock = vi.fn().mockResolvedValue(Response.json(items, init));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  process.env.APIFY_TOKEN = 'apify_api_test';
});

describe('handleInstagramFollower', () => {
  test('stores the follower count from the actor run', async () => {
    query.bandApplication.findFirst.mockResolvedValue({
      id: 'app1',
      instagram: 'kulturspektakel',
    });
    const fetchMock = mockApify([
      {username: 'kulturspektakel', followersCount: 2570, private: false},
    ]);

    await handleInstagramFollower(payload('app1'));

    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toContain('apify~instagram-profile-scraper');
    expect(options.headers.Authorization).toBe('Bearer apify_api_test');
    expect(JSON.parse(options.body)).toEqual({usernames: ['kulturspektakel']});

    expect(updates).toHaveBeenCalledWith(
      'BandApplication',
      {instagramFollower: 2570},
      ['app1'],
    );
  });

  test('skips applications without an instagram handle', async () => {
    query.bandApplication.findFirst.mockResolvedValue({
      id: 'app1',
      instagram: null,
    });
    const fetchMock = mockApify([]);

    await handleInstagramFollower(payload('app1'));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(updates).not.toHaveBeenCalled();
  });

  test('skips junk handles without paying for an actor run', async () => {
    query.bandApplication.findFirst.mockResolvedValue({
      id: 'app1',
      instagram: 'https://instagram.com/foo?utm=1',
    });
    const fetchMock = mockApify([]);

    await handleInstagramFollower(payload('app1'));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(updates).not.toHaveBeenCalled();
  });

  test('treats an unknown handle as a no-op', async () => {
    query.bandApplication.findFirst.mockResolvedValue({
      id: 'app1',
      instagram: 'nope',
    });
    mockApify([
      {
        username: 'nope',
        error: 'not_found',
        errorDescription: 'Post does not exist',
      },
    ]);

    await handleInstagramFollower(payload('app1'));
    expect(updates).not.toHaveBeenCalled();
  });

  test('gives up on a profile the actor cannot read', async () => {
    query.bandApplication.findFirst.mockResolvedValue({
      id: 'app1',
      instagram: 'private.band',
    });
    mockApify([
      {
        error: 'no_items',
        errorDescription: 'Empty or private data for provided input',
      },
    ]);

    await handleInstagramFollower(payload('app1'));
    expect(updates).not.toHaveBeenCalled();
  });

  test('throws when the actor returns no usable item, so the task retries', async () => {
    query.bandApplication.findFirst.mockResolvedValue({
      id: 'app1',
      instagram: 'kulturspektakel',
    });
    mockApify([]);

    await expect(handleInstagramFollower(payload('app1'))).rejects.toThrow(
      /No follower count/,
    );
  });

  test('throws on an Apify error response', async () => {
    query.bandApplication.findFirst.mockResolvedValue({
      id: 'app1',
      instagram: 'kulturspektakel',
    });
    mockApify({error: {message: 'nope'}}, {status: 401});

    await expect(handleInstagramFollower(payload('app1'))).rejects.toThrow(
      /Apify HTTP401/,
    );
  });
});
