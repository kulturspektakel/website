import {beforeEach, describe, expect, test, vi} from 'vitest';

const {enqueueGcpTask} = vi.hoisted(() => ({enqueueGcpTask: vi.fn()}));
const {sendMessage} = vi.hoisted(() => ({sendMessage: vi.fn()}));

vi.mock('../../server/enqueueGcpTask.server', () => ({enqueueGcpTask}));
vi.mock('../../server/slack.server', () => ({sendMessage}));

const {handleCreateRentalRequest} = await import('./create-rental-request');

function taskRequest(body: unknown) {
  return new Request('https://example.test/x', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: {'content-type': 'application/json'},
  });
}

// ICU sets the dash in a date range between thin spaces (U+2009).
const payload = {
  items: ['zelte', 'spuelmobil'],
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

describe('handleCreateRentalRequest', () => {
  test('posts to #spülmobil and sends both emails', async () => {
    const res = await handleCreateRentalRequest(taskRequest(payload));
    expect(res.status).toBe(204);

    expect(sendMessage).toHaveBeenCalledWith({
      channel: 'CHEU9SS48',
      text: [
        '*Neue Spülmobil-Anfrage*',
        '*Außerdem angefragt:* Zelte',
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
      subject: 'Verleih-Anfrage von Erika Musterfrau',
      text: expect.stringContaining(
        'Was: Spülmobil, Zelte\nZeitraum: Sa., 5.\u2009–\u2009Mi., 9. Dezember 2026 (5 Tage)',
      ),
    });

    expect(enqueueGcpTask).toHaveBeenCalledWith('send-email', {
      from: 'Kulturspektakel Gauting Lager <lager@kulturspektakel.de>',
      to: 'erika@example.test',
      template: 'confirmRentalRequest',
      variables: {range: '5.–9. Dezember 2026', items: 'Spülmobil, Zelte'},
    });
  });

  test('without the Spülmobil, only the emails go out', async () => {
    const res = await handleCreateRentalRequest(
      taskRequest({...payload, items: ['zelte', 'anderes']}),
    );
    expect(res.status).toBe(204);
    expect(sendMessage).not.toHaveBeenCalled();
    expect(enqueueGcpTask).toHaveBeenCalledTimes(2);
    expect(enqueueGcpTask).toHaveBeenCalledWith(
      'send-email',
      expect.objectContaining({
        to: 'lager@kulturspektakel.de',
        text: expect.stringContaining('Was: Zelte, Anderes'),
      }),
    );
  });

  test('Slack lists no other items when only the Spülmobil is asked for', async () => {
    await handleCreateRentalRequest(
      taskRequest({...payload, items: ['spuelmobil']}),
    );
    const text: string = sendMessage.mock.calls[0][0].text;
    expect(text.startsWith('*Neue Spülmobil-Anfrage*\n*Zeitraum:*')).toBe(true);
    expect(text).not.toContain('Außerdem');
  });

  test('a single day has no day count', async () => {
    await handleCreateRentalRequest(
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
      handleCreateRentalRequest(taskRequest(payload)),
    ).rejects.toThrow('channel_not_found');
    expect(enqueueGcpTask).not.toHaveBeenCalled();
  });
});
