import {GMAIL_ACCOUNTS, gmailClient} from '../../server/gmail.server';

const PUBSUB_TOPIC = 'projects/gmail-reminder-api/topics/mail-reminder';

/**
 * Daily cron (Cloud Scheduler) that refreshes the Gmail Pub/Sub watch on each
 * of our 3 accounts. Gmail watches expire after 7 days, so renewing every 24h
 * keeps them healthy. Replaces the legacy `gmailSubscription` task.
 *
 * The only task handler with a non-204 result: a partial failure returns a
 * plain 500 (each failed account is logged) so Cloud Scheduler records the run
 * as failed.
 */
export async function handleGmailWatchRefresh(): Promise<Response | void> {
  const results = await Promise.allSettled(
    GMAIL_ACCOUNTS.map(async (account) => {
      const gmail = await gmailClient(account);
      await gmail.users.watch({
        userId: 'me',
        requestBody: {
          labelIds: ['INBOX'],
          topicName: PUBSUB_TOPIC,
        },
      });
    }),
  );

  const failed = results
    .map((r, i) => ({result: r, account: GMAIL_ACCOUNTS[i]}))
    .filter(({result}) => result.status === 'rejected');
  if (failed.length > 0) {
    for (const {account, result} of failed) {
      console.error(
        `[gmail-watch-refresh] ${account} failed:`,
        (result as PromiseRejectedResult).reason,
      );
    }
    return new Response('partial failure', {status: 500});
  }
}
