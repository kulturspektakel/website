import {describe, expect, test, vi} from 'vitest';

const {handleNonceInvalidate} = vi.hoisted(() => ({
  handleNonceInvalidate: vi.fn(),
}));
vi.mock('./nonce-invalidate', () => ({handleNonceInvalidate}));

const {dispatchTask} = await import('./index');

function post(body: string) {
  return new Request('https://example.test/api/tasks/x', {
    method: 'POST',
    body,
    headers: {'content-type': 'application/json'},
  });
}

describe('dispatchTask', () => {
  test('passes the parsed payload to the handler and returns 204', async () => {
    const res = await dispatchTask('nonce-invalidate', post('{"nonce":"n-1"}'));
    expect(res.status).toBe(204);
    expect(handleNonceInvalidate).toHaveBeenCalledWith({nonce: 'n-1'});
  });

  test('unknown task → ApiError(404)', async () => {
    await expect(dispatchTask('constructor', post('{}'))).rejects.toMatchObject(
      {code: 404},
    );
  });

  test('malformed JSON → ApiError(400)', async () => {
    await expect(
      dispatchTask('nonce-invalidate', post('not json')),
    ).rejects.toMatchObject({code: 400});
  });
});
