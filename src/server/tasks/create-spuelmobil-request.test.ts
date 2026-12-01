import {beforeEach, describe, expect, test, vi} from 'vitest';

const {enqueueGcpTask} = vi.hoisted(() => ({enqueueGcpTask: vi.fn()}));
const {sendMessage} = vi.hoisted(() => ({sendMessage: vi.fn()}));

vi.mock('../../server/enqueueGcpTask.server', () => ({enqueueGcpTask}));
vi.mock('../../server/slack.server', () => ({sendMessage}));

const {handleCreateSpuelmobilRequest} =
  await import('./create-spuelmobil-request');

function taskRequest(body: unknown) {
  return new Request('https://example.test/x', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: {'content-type': 'application/json'},
  });
}

// ICU sets the dash in a date range between thin spaces (U+2009).
const payload = {
  name: 'Erika Musterfrau',
  email: 'erika@example.test',
  usage: 'verein',
  message: 'Sommerfest im Garten\n<b>bitte</b> mit Anhänger & Kabel',
  range: {start: '2026-12-05', end: '2026-12-09'},
};

beforeEach(() => {
  vi.clearAllMocks();
  enqueueGcpTask.mockResolvedValue(undefined);
  sendMessage.mockResolvedValue(undefined);
});

describe('handleCreateSpuelmobilRequest', () => {
  test('posts to #spülmobil and sends both emails', async () => {
    const res = await handleCreateSpuelmobilRequest(taskRequest(payload));
    expect(res.status).toBe(204);

    expect(sendMessage).toHaveBeenCalledWith({
      channel: 'CHEU9SS48',
      text: [
        '*Neue Spülmobil-Anfrage*',
        '*Zeitraum:* Sa., 5.\u2009–\u2009Mi., 9. Dezember 2026 (5 Tage)',
        '*Name:* Erika Musterfrau',
        '*E-Mail:* erika@example.test',
        '*Nutzung:* Verein/Initiative',
        // Escaped, so the user's text can't become Slack links or mentions.
        '> Sommerfest im Garten\n> &lt;b&gt;bitte&lt;/b&gt; mit Anhänger &amp; Kabel',
      ].join('\n'),
      unfurl_links: false,
    });

    expect(enqueueGcpTask).toHaveBeenCalledWith('send-email', {
      from: 'Kulturspektakel Gauting <info@kulturspektakel.de>',
      to: 'lager@kulturspektakel.de',
      replyTo: {name: 'Erika Musterfrau', address: 'erika@example.test'},
      subject: 'Spülmobil-Anfrage von Erika Musterfrau',
      text: expect.stringContaining(
        'Zeitraum: Sa., 5.\u2009–\u2009Mi., 9. Dezember 2026 (5 Tage)',
      ),
    });

    expect(enqueueGcpTask).toHaveBeenCalledWith('send-email', {
      from: 'Kulturspektakel Gauting Lager <lager@kulturspektakel.de>',
      to: 'erika@example.test',
      template: 'confirmSpuelmobilRequest',
      variables: {range: '5.–9. Dezember 2026'},
    });
  });

  test('a single day has no day count', async () => {
    await handleCreateSpuelmobilRequest(
      taskRequest({
        ...payload,
        range: {start: '2026-12-05', end: '2026-12-05'},
      }),
    );
    expect(sendMessage.mock.calls[0][0].text).toContain(
      '*Zeitraum:* Sa., 5. Dezember 2026\n',
    );
  });

  test('queues no email when Slack fails, so a retry sends each once', async () => {
    sendMessage.mockRejectedValue(new Error('channel_not_found'));
    await expect(
      handleCreateSpuelmobilRequest(taskRequest(payload)),
    ).rejects.toThrow('channel_not_found');
    expect(enqueueGcpTask).not.toHaveBeenCalled();
  });
});
