import {enqueueGcpTask} from '../../server/enqueueGcpTask.server';
import {readJsonPayload} from '../../server/readJsonPayload.server';
import {sendMessage} from '../../server/slack.server';
import {SlackChannel} from '../../utils/slackChannels';
import {locale} from '../../utils/dateUtils';
import {escapeSlack} from '../../server/slackEscape';
import {
  dayCount,
  parseDay,
  USAGE_LABELS,
  type SpuelmobilRequest,
} from '../../utils/spuelmobil';

export type CreateSpuelmobilRequestPayload = SpuelmobilRequest;

// `formatRange` merges what both ends share: "5.–9. Dezember 2026". The
// internal one keeps weekdays (weekend or not matters when planning).
const internalRange = new Intl.DateTimeFormat(locale, {
  weekday: 'short',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const requesterRange = new Intl.DateTimeFormat(locale, {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

/**
 * Fans a Spülmobil request from `/spülmobil` out to three places: a message in
 * #spülmobil, a notification email to lager@ (Reply-To the requester, so
 * answering it goes straight back to them), and a confirmation email to the
 * requester.
 *
 * Slack goes first: if it fails, Cloud Tasks retries this task before any
 * email was queued, so a retry can't send the emails twice. The emails go via
 * the `send-email` task, so each retries on its own.
 */
export async function handleCreateSpuelmobilRequest(
  request: Request,
): Promise<Response> {
  const data = await readJsonPayload<CreateSpuelmobilRequestPayload>(request);

  const start = parseDay(data.range.start);
  const end = parseDay(data.range.end);
  const days = dayCount(data.range);
  const range = `${internalRange.formatRange(start, end)}${
    days > 1 ? ` (${days} Tage)` : ''
  }`;
  const usage = USAGE_LABELS[data.usage];

  await sendMessage({
    channel: SlackChannel.spuelmobil,
    text: [
      '*Neue Spülmobil-Anfrage*',
      `*Zeitraum:* ${range}`,
      `*Name:* ${escapeSlack(data.name)}`,
      `*E-Mail:* ${escapeSlack(data.email)}`,
      `*Nutzung:* ${usage}`,
      // Quoted line by line, so a multi-line message stays one block.
      escapeSlack(data.message)
        .split('\n')
        .map((line) => `> ${line}`)
        .join('\n'),
    ].join('\n'),
    unfurl_links: false,
  });

  await Promise.all([
    enqueueGcpTask('send-email', {
      from: 'Kulturspektakel Gauting <info@kulturspektakel.de>',
      to: 'lager@kulturspektakel.de',
      replyTo: {name: data.name, address: data.email},
      subject: `Spülmobil-Anfrage von ${data.name}`,
      text: `Zeitraum: ${range}
Name: ${data.name}
E-Mail: ${data.email}
Nutzung: ${usage}

${data.message}
`,
    }),
    // Only our own formatted text goes into the template: its variables are
    // inserted into the HTML unescaped.
    enqueueGcpTask('send-email', {
      // From lager@, who handle the Spülmobil — the email invites replies.
      from: 'Kulturspektakel Gauting Lager <lager@kulturspektakel.de>',
      to: data.email,
      template: 'confirmSpuelmobilRequest',
      variables: {range: requesterRange.formatRange(start, end)},
    }),
  ]);

  return new Response(null, {status: 204});
}
