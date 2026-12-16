import {Readable} from 'node:stream';
import {addDays} from 'date-fns';
import {eq} from 'drizzle-orm';
import type {gmail_v1} from '@googleapis/gmail';
import {db} from '../../server/db.server';
import {gmailReminders} from '../../server/db/schema';
import {readJsonPayload} from '../../server/readJsonPayload.server';
import {slackApiRequest} from '../../server/slack.server';
import {enqueueGcpTask} from '../../server/enqueueGcpTask.server';
import {
  getHeaderField,
  gmailClient,
  gmailLabelIds,
  GMAIL_LABELS,
  GMAIL_MODIFY_SCOPE,
  GMAIL_MOVE_SOURCE,
  GMAIL_MOVES,
  GMAIL_REMINDERS,
  slackAttachment,
} from '../../server/gmail.server';
import {
  classifyMessage,
  decidedLabels,
  type KultbotLabel,
} from '../../server/mailClassifier.server';

export type GmailClassifyPayload = {
  account: string;
  messageId: string;
  /** Set for mails that were moved here — they never move again. */
  skipMove?: boolean;
};

/**
 * Cloud Task, enqueued by `gmail-notification` for every new inbound mail.
 * Runs in this order:
 *
 *   1. Label: if the inbox is opted in via `GMAIL_LABELS`, classify the mail
 *      with Jev and apply the mapped labels. Labels the inbox doesn't map are
 *      skipped. If Jev fails we carry on unlabelled (fail open).
 *   2. Move (info@ only): if a `GMAIL_MOVES` rule matches an applied label and the mail
 *      starts a new thread, move it to the target inbox and stop — the target
 *      inbox's own watch picks it up and notifies there.
 *   3. Notify: Slack message, then schedule reminders (only for
 *      `actionRequired` mails if `remindOnlyIfActionRequired`).
 *
 * Safe to retry without duplicate Slack messages: everything that can fail
 * (labelling, moving) runs before the notification, which is the last step and
 * can't fail the task (`allSettled`) — so a retry only happens before anything
 * was posted. Labelling is idempotent and a move first checks whether the
 * target already has the mail.
 */
export async function handleGmailClassify(request: Request): Promise<Response> {
  const {account, messageId, skipMove} =
    await readJsonPayload<GmailClassifyPayload>(request);
  const config = GMAIL_REMINDERS[account];
  if (!config) {
    return new Response(null, {status: 204});
  }

  const labelMap = GMAIL_LABELS[account] ?? {};
  const moves = account === GMAIL_MOVE_SOURCE && !skipMove ? GMAIL_MOVES : {};
  const gmail = await gmailClient(account, GMAIL_MODIFY_SCOPE);
  const message = await gmail.users.messages
    .get({userId: 'me', id: messageId, format: 'full'})
    .then((r) => r.data)
    .catch(() => null);
  if (!message?.id) {
    return new Response(null, {status: 204});
  }

  const result = await applyLabels(gmail, account, messageId, labelMap);
  const applied = result?.applied ?? [];

  const moveLabel = (Object.keys(moves) as KultbotLabel[]).find((label) =>
    applied.some((a) => a.label === label),
  );
  if (result && moveLabel && (await isNewThread(gmail, message))) {
    await moveMessage(gmail, message, result.raw, moves[moveLabel]!);
    return new Response(null, {status: 204});
  }

  const labelNames = applied.map((a) => labelMap[a.label]);
  const actionLabelId = applied.find((a) => a.label === 'actionRequired')?.id;
  // Without a working actionRequired decision, remind rather than drop the mail.
  const remind =
    !config.remindOnlyIfActionRequired ||
    !labelMap.actionRequired ||
    !result ||
    actionLabelId != null;

  await Promise.allSettled([
    slackApiRequest('chat.postMessage', {
      channel: config.channel,
      text: `Neue E-Mail für ${account}${labelNames.length ? ` · ${labelNames.join(', ')}` : ''}`,
      attachments: [slackAttachment(message, account)],
    }),
    ...(remind ? config.reminderInDays : []).map((days) =>
      enqueueGcpTask(
        'gmail-reminder',
        {account, messageId, requireLabelId: actionLabelId},
        {scheduleAt: addDays(new Date(), days)},
      ),
    ),
  ]);
  // Keep the `GmailReminders` dedup row even without a reminder: applying
  // labels fires the Gmail watch again, and without the row that
  // notification would look like a new mail (second Slack message).

  return new Response(null, {status: 204});
}

/**
 * Classify and apply the labels this inbox maps. Returns `null` when the inbox
 * isn't opted in or classification failed, else the applied labels (with
 * their Gmail ids) and the raw message for a possible move.
 */
async function applyLabels(
  gmail: gmail_v1.Gmail,
  account: string,
  messageId: string,
  labelMap: Partial<Record<KultbotLabel, string>>,
): Promise<{
  raw: string;
  applied: Array<{label: KultbotLabel; id: string}>;
} | null> {
  if (Object.keys(labelMap).length === 0) {
    return null;
  }
  let raw: string;
  let ids: Map<string, string>;
  let decided: KultbotLabel[];
  try {
    const [{data}, labelIds] = await Promise.all([
      gmail.users.messages.get({userId: 'me', id: messageId, format: 'raw'}),
      gmailLabelIds(gmail),
    ]);
    raw = data.raw!;
    ids = labelIds;
    decided = decidedLabels(await classifyMessage(raw));
  } catch (e) {
    console.error(`[gmail-classify] classification failed for ${account}`, e);
    return null;
  }

  const applied = decided.flatMap((label) => {
    const name = labelMap[label];
    const id = name && ids.get(name);
    if (name && !id) {
      console.warn(`[gmail-classify] label "${name}" missing in ${account}`);
    }
    return id ? [{label, id}] : [];
  });
  if (applied.length > 0) {
    await gmail.users.messages.modify({
      userId: 'me',
      id: messageId,
      requestBody: {addLabelIds: applied.map((a) => a.id)},
    });
  }
  return {raw, applied};
}

/**
 * Only the first message of a thread may be moved, never a reply. A mail
 * counts as a reply if its thread here has other messages, or if a mail its
 * reply headers reference is in this inbox (received or sent).
 *
 * Reply headers alone don't count: cold pitches often "follow up" on the
 * sender's own earlier mail that never reached us, so they'd never move. The
 * catch is a genuine reply to a conversation this inbox was never part of —
 * it looks the same and is moved too (accepted trade-off).
 */
async function isNewThread(
  gmail: gmail_v1.Gmail,
  message: gmail_v1.Schema$Message,
): Promise<boolean> {
  if (!message.threadId) {
    return false;
  }
  const {data} = await gmail.users.threads.get({
    userId: 'me',
    id: message.threadId,
    format: 'minimal',
  });
  if (data.messages?.length !== 1) {
    return false;
  }
  const known = await Promise.all(
    referencedMessageIds(message).map((id) =>
      gmail.users.messages
        .list({
          userId: 'me',
          q: `rfc822msgid:${id}`,
          maxResults: 1,
          includeSpamTrash: true,
        })
        .then((r) => (r.data.messages?.length ?? 0) > 0),
    ),
  );
  return !known.includes(true);
}

/** Message-IDs from In-Reply-To and the most recent References (capped). */
function referencedMessageIds(message: gmail_v1.Schema$Message): string[] {
  // In-Reply-To last, so the cap below never drops it.
  const ids = [
    getHeaderField(message, 'references'),
    getHeaderField(message, 'in-reply-to'),
  ].flatMap((h) => h?.match(/<[^<>\s]+>/g) ?? []);
  // References lists the whole chain oldest-first; the recent end is enough.
  return [...new Set(ids)].slice(-5).map((id) => id.slice(1, -1));
}

/**
 * Move a mail to another of our inboxes: insert the raw message there (INBOX +
 * UNREAD), then trash it here. If the target already has it (a retry after the
 * insert), the insert is skipped.
 *
 * The copy is then handled like a newly arrived mail in the target inbox
 * (labels, Slack, reminders) by enqueueing `gmail-classify` for it directly.
 * We can't rely on the target's `gmail-notification`: Gmail dates the copy by
 * its `Date` header, so anything moved more than 5 minutes after arrival
 * (manual moves from Slack, retries) would be ignored there as old mail. When
 * the mail is fresh, the watch may pick it up too — the `GmailReminders` row
 * decides which path wins.
 */
export async function moveMessage(
  source: gmail_v1.Gmail,
  message: gmail_v1.Schema$Message,
  raw: string,
  targetAccount: string,
) {
  const target = await gmailClient(targetAccount, GMAIL_MODIFY_SCOPE);
  const rfcId = getHeaderField(message, 'message-id');
  let targetId = rfcId
    ? (
        await target.users.messages.list({
          userId: 'me',
          q: `rfc822msgid:${rfcId}`,
          maxResults: 1,
        })
      ).data.messages?.at(0)?.id
    : null;

  if (!targetId) {
    const {data} = await target.users.messages.insert({
      userId: 'me',
      requestBody: {labelIds: ['INBOX', 'UNREAD']},
      media: {
        mimeType: 'message/rfc822',
        // googleapis uploads need a stream; a Buffer fails at `.pipe`.
        body: Readable.from(Buffer.from(raw, 'base64url')),
      },
    });
    targetId = data.id;
  }

  if (targetId) {
    const claimed = await db
      .insert(gmailReminders)
      .values({messageId: targetId, account: targetAccount})
      .onConflictDoNothing()
      .returning();
    if (claimed.length > 0) {
      try {
        await enqueueGcpTask('gmail-classify', {
          account: targetAccount,
          messageId: targetId,
          skipMove: true,
        } satisfies GmailClassifyPayload);
      } catch (e) {
        // Release the claim so a retry can enqueue again.
        await db
          .delete(gmailReminders)
          .where(eq(gmailReminders.messageId, targetId));
        throw e;
      }
    }
  }
  await source.users.messages.trash({userId: 'me', id: message.id!});
}
