import {and, eq, gt} from 'drizzle-orm';
import {db} from '../db.server';
import {nonceRequest, twoFactor as twoFactorTable} from '../db/schema';
import {ApiError} from '../apiError.server';
import {postResponseUrl} from '../slack.server';
import {
  archiveGmailMessage,
  gmailClient,
  GMAIL_MODIFY_SCOPE,
  GMAIL_REMINDERS,
  showGmailModal,
  slackAttachment,
} from '../gmail.server';
import {moveMessage} from '../tasks/gmail-classify';
import {generateTwoFactorCodeResponse} from './twofactor';
import {
  assignCrewCard,
  showCrewCardAssignmentModal,
} from './crewCardEnrollment';
import {openNuclinoLoginModal} from './token';
import {
  handleLostCardSubmission,
  LOST_CARD_ACTION,
  LOST_CARD_VIEW,
  openLostCardModal,
} from './crewCardLost';
import {handleCrewCardWalletChoice} from './crewCard';
import {CREW_CARD_WALLET_ACTIONS} from './crewCardWalletActions';
import {CrewCardType} from '../../utils/enums';

/**
 * Migrated from `~/api.kulturspektakel.de/src/routes/slack/interaction.ts`.
 *
 * Slack interactivity webhook. Slack POSTs `application/x-www-form-urlencoded`
 * with a `payload` field (JSON). Handles button clicks (block_actions) and modal
 * submissions (view_submission).
 */

type SlackInteractionPayload = {
  trigger_id: string;
  user: {id: string; username: string; name: string};
};

type SlackButtonAction = {
  type: 'button';
  action_id:
    | 'approve-nonce-request'
    | 'reject-nonce-request'
    | 'two-factor-code'
    | 'assign-crew-card-modal'
    | typeof LOST_CARD_ACTION
    | (typeof CREW_CARD_WALLET_ACTIONS)[keyof typeof CREW_CARD_WALLET_ACTIONS]
    | 'nuclino-login-generation'
    | 'nuclino-login-open'
    | 'show-gmail'
    | 'archive-gmail';
  value?: string;
};

type SlackUserSelectAction = {
  type: 'users_select';
  action_id: 'users_select-action';
  selected_user: string;
};

type SlackStaticSelectAction = {
  type: 'static_select';
  action_id: 'move-gmail';
  selected_option: {value: string};
};

type SlackBlockActionPayload = SlackInteractionPayload & {
  type: 'block_actions';
  actions: Array<
    SlackButtonAction | SlackUserSelectAction | SlackStaticSelectAction
  >;
  response_url: string;
  // Present when the action fired from a channel message …
  container?: {type: string; message_ts?: string; channel_id?: string};
  message?: {blocks?: Array<{type: string}>};
  // … or from within an open modal.
  view?: {id: string; private_metadata?: string};
};

type SlackViewSubmissionPayload = SlackInteractionPayload & {
  type: 'view_submission';
  view: {
    private_metadata?: string;
    callback_id: string;
    state: {
      values: {
        [block: string]: {
          [action: string]:
            | {type: 'plain_text_input'; value: string}
            | {type: 'users_select'; selected_user: string}
            | {type: 'radio_buttons'; selected_option: {value: string} | null};
        };
      };
    };
  };
};

const ok = () => new Response(null, {status: 200});

export async function handleSlackInteraction(
  request: Request,
): Promise<Response> {
  const form = await request.formData();
  const raw = form.get('payload');
  if (typeof raw !== 'string') {
    throw new ApiError(400, 'Missing payload');
  }
  let payload: SlackBlockActionPayload | SlackViewSubmissionPayload;
  try {
    payload = JSON.parse(raw);
  } catch (e) {
    throw new ApiError(400, 'Invalid payload', e as Error);
  }

  switch (payload.type) {
    case 'block_actions': {
      const [action] = payload.actions ?? [];
      switch (action?.action_id) {
        case 'approve-nonce-request':
        case 'reject-nonce-request': {
          if (!action.value) {
            throw new ApiError(400, 'Invalid input');
          }
          const decided = await db
            .update(nonceRequest)
            .set({
              status:
                action.action_id === 'approve-nonce-request'
                  ? 'Approved'
                  : 'Rejected',
            })
            .where(
              and(
                eq(nonceRequest.id, action.value),
                gt(nonceRequest.expiresAt, new Date()),
              ),
            )
            .returning({id: nonceRequest.id});
          if (decided.length === 0) {
            // Expired (or already cleaned up) before anyone clicked.
            throw new Error('Nonce request not found or expired');
          }
          await postResponseUrl(payload.response_url, {
            delete_original: 'true',
          });
          return ok();
        }
        case 'two-factor-code': {
          if (!action.value) {
            throw new ApiError(400, 'Invalid input');
          }
          const parts = action.value.split('@');
          const service = parts.pop();
          const account = parts.join('@');
          const twoFactor = await db.query.twoFactor.findFirst({
            where: and(
              eq(twoFactorTable.service, service!),
              eq(twoFactorTable.account, account),
            ),
          });
          if (!twoFactor) {
            throw new Error(`Unknown two-factor account ${action.value}`);
          }
          const response = await generateTwoFactorCodeResponse(
            payload.user.id,
            twoFactor,
          );
          await postResponseUrl(payload.response_url, {
            replace_original: 'true',
            ...response,
          });
          return ok();
        }
        case 'assign-crew-card-modal': {
          if (!action.value) {
            throw new ApiError(400, 'Invalid input');
          }
          await showCrewCardAssignmentModal(
            action.value,
            payload.trigger_id,
            payload.response_url,
          );
          return ok();
        }
        case LOST_CARD_ACTION: {
          if (!action.value) {
            throw new ApiError(400, 'Invalid input');
          }
          await openLostCardModal({
            cardId: action.value,
            triggerId: payload.trigger_id,
            responseUrl: payload.response_url,
            blocks: payload.message?.blocks,
          });
          return ok();
        }
        case CREW_CARD_WALLET_ACTIONS.APPLE_WALLET:
        case CREW_CARD_WALLET_ACTIONS.GOOGLE_WALLET: {
          await handleCrewCardWalletChoice({
            userId: payload.user.id,
            cardType:
              action.action_id === CREW_CARD_WALLET_ACTIONS.APPLE_WALLET
                ? CrewCardType.APPLE_WALLET
                : CrewCardType.GOOGLE_WALLET,
            responseUrl: payload.response_url,
          });
          return ok();
        }
        case 'nuclino-login-generation': {
          await openNuclinoLoginModal(
            payload.user.id,
            payload.trigger_id,
            action.value,
          );
          return ok();
        }
        case 'show-gmail': {
          if (!action.value) {
            throw new ApiError(400, 'Invalid input');
          }
          const {account, messageId} = JSON.parse(action.value) as {
            account: string;
            messageId: string;
          };
          // `account` becomes the delegation `subject` — gate to known inboxes
          // rather than trusting the (unsigned) button payload.
          if (!(account in GMAIL_REMINDERS)) {
            throw new ApiError(400, 'Unknown account');
          }
          await showGmailModal(account, messageId, payload.trigger_id);
          return ok();
        }
        case 'archive-gmail': {
          // Fired from the channel-message button (`action.value` +
          // `response_url`).
          if (!action.value) {
            throw new ApiError(400, 'Invalid input');
          }
          const {account, messageId} = JSON.parse(action.value) as {
            account: string;
            messageId: string;
          };
          // `account` becomes the delegation `subject`, i.e. which mailbox we
          // impersonate — so gate it to our known shared inboxes rather than
          // trusting the button payload (the interaction endpoint is unsigned).
          if (!(account in GMAIL_REMINDERS)) {
            throw new ApiError(400, 'Unknown account');
          }
          // Archive first — only rewrite the Slack message once the mail has
          // actually left the inbox, so a failed modify surfaces as an error
          // rather than a false "archiviert" note.
          await archiveGmailMessage(account, messageId);

          const gmail = await gmailClient(account);
          const message = await gmail.users.messages
            .get({id: messageId, userId: 'me'})
            .catch(() => null);
          const attachments = message?.data
            ? [
                slackAttachment(message.data, account, {
                  archivedBy: payload.user.id,
                }),
              ]
            : [];

          await postResponseUrl(payload.response_url, {
            replace_original: 'true',
            text: '',
            attachments,
          });
          return ok();
        }
        case 'move-gmail': {
          const {account, messageId, to} = JSON.parse(
            action.selected_option.value,
          ) as {account: string; messageId: string; to: string};
          // Both become delegation subjects — gate them to our known inboxes
          // (the interaction endpoint is unsigned).
          if (
            !(account in GMAIL_REMINDERS) ||
            !(to in GMAIL_REMINDERS) ||
            account === to
          ) {
            throw new ApiError(400, 'Unknown account');
          }
          const gmail = await gmailClient(account, GMAIL_MODIFY_SCOPE);
          const [{data: message}, {data: raw}] = await Promise.all([
            gmail.users.messages.get({userId: 'me', id: messageId}),
            gmail.users.messages.get({
              userId: 'me',
              id: messageId,
              format: 'raw',
            }),
          ]);
          // Move first, so the Slack note only appears once it really happened.
          await moveMessage(gmail, message, raw.raw!, to);

          await postResponseUrl(payload.response_url, {
            replace_original: 'true',
            text: '',
            attachments: [
              slackAttachment(message, account, {
                movedTo: {account: to, by: payload.user.id},
              }),
            ],
          });
          return ok();
        }
        // The /nuclino modal button is a url button; clicking it also fires an
        // interaction we just ack (the url opens the login redirect itself).
        case 'nuclino-login-open':
        case 'users_select-action':
          return ok();
        default:
          console.error('Unknown action', action);
          return ok();
      }
    }
    case 'view_submission': {
      if (payload.view.callback_id === 'assign-crew-card') {
        const values = Object.values(payload.view.state.values).flatMap(
          Object.values,
        );
        const slackUserId = values.find(
          (v) => v.type === 'users_select',
        )?.selected_user;
        const nonSlackUser = values.find(
          (v) => v.type === 'plain_text_input',
        )?.value;

        await assignCrewCard(
          slackUserId,
          nonSlackUser,
          payload.user.id,
          payload.view.private_metadata!,
        );
        return Response.json({response_action: 'clear'});
      }
      if (payload.view.callback_id === LOST_CARD_VIEW) {
        const scope = Object.values(payload.view.state.values)
          .flatMap(Object.values)
          .find((v) => v.type === 'radio_buttons')?.selected_option?.value;
        await handleLostCardSubmission({
          userId: payload.user.id,
          privateMetadata: payload.view.private_metadata!,
          scope,
        });
        return Response.json({response_action: 'clear'});
      }
      console.error('Unknown view_submission', payload.view.callback_id);
      return ok();
    }
    default:
      console.error('Unknown payload', payload);
      return ok();
  }
}
