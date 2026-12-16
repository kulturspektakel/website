import {sendGmail, type SendAsAccount} from '../../server/gmail.server';

export type SendGmailPayload = {
  account: SendAsAccount;
  to: string;
  subject: string;
  text: string;
};

/**
 * Send a plain-text email via the Gmail API (impersonating one of our
 * mailboxes) so it appears in that account's Sent folder.
 */
export async function handleSendGmail(data: SendGmailPayload): Promise<void> {
  await sendGmail(data);
}
