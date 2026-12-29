import {postResponseUrl, sendMessage, slackApiRequest} from '../slack.server';
import {cardWithHolderCards, suspendLostCards} from '../crewCards.server';
import {holderName} from '../cardUtils.server';
import {byteArrayToString, formatSerial} from '../../utils/cardUtils';
import {CrewCardType} from '../../utils/enums';
import {SlackChannel} from '../../utils/slackChannels';

/** The button in #crewcards and the modal it opens. */
export const LOST_CARD_ACTION = 'suspend-lost-crew-card';
export const LOST_CARD_VIEW = 'suspend-lost-crew-card';
const SCOPE_ACTION = 'suspend-lost-crew-card-scope';

type SlackBlock = {type: string};

/**
 * The "Deaktivieren" button for #crewcards messages that announce a holder's
 * card (the wallet issuance, a physical card's assignment). `cardId` is the
 * CrewCard row's id, so the button only ever hits that issuance, not a later
 * card on the same chip. It opens the modal (`openLostCardModal`), which is
 * the confirmation.
 */
export function lostCardActions(cardId: string) {
  return {
    type: 'actions',
    elements: [
      {
        type: 'button',
        text: {type: 'plain_text', text: 'Deaktivieren', emoji: true},
        style: 'danger',
        value: cardId,
        action_id: LOST_CARD_ACTION,
      },
    ],
  };
}

/**
 * "Wallet-Pass `A1:…`" or "physische CrewCard `53:…`", for the messages and
 * the modal; `article` for "hat auch einen Wallet-Pass …".
 */
function cardLabel(
  card: {serial: Uint8Array; cardType: string; validUntil?: Date},
  {article = false} = {},
) {
  const wallet = card.cardType === CrewCardType.APPLE_WALLET;
  const kind = wallet ? 'Wallet-Pass' : 'physische CrewCard';
  const expired = card.validUntil && card.validUntil <= new Date();
  return `${article ? (wallet ? 'einen ' : 'eine ') : ''}${kind} \`${formatSerial(byteArrayToString(card.serial))}\`${expired ? ' (abgelaufen)' : ''}`;
}

/** The message as it was, with `note` in place of its button. */
function replaceButton(
  responseUrl: string,
  blocks: SlackBlock[] | undefined,
  note: string,
) {
  return postResponseUrl(responseUrl, {
    replace_original: 'true',
    text: note,
    blocks: [
      ...(blocks ?? []).filter(({type}) => type !== 'actions'),
      {type: 'context', elements: [{type: 'mrkdwn', text: note}]},
    ],
  });
}

const capitalize = (text: string) => text[0].toUpperCase() + text.slice(1);

const ALREADY_SUSPENDED = 'Diese CrewCard war schon deaktiviert.';

/**
 * The button's click: a modal confirming the deactivation. If the holder has
 * other live cards, it also asks whether to deactivate only this one (the
 * default) or all of them. A card that isn't live anymore gets no modal, just
 * a note in place of the button.
 */
export async function openLostCardModal({
  cardId,
  triggerId,
  responseUrl,
  blocks,
}: {
  cardId: string;
  triggerId: string;
  responseUrl: string;
  /** The message's blocks, to keep everything but the button. */
  blocks: SlackBlock[] | undefined;
}) {
  const card = await cardWithHolderCards(cardId);
  const live = card?.holder.crewCards ?? [];
  const self = live.find(({id}) => id === cardId);
  if (!card || !self) {
    await replaceButton(responseUrl, blocks, ALREADY_SUSPENDED);
    return;
  }
  // A holder has at most one live card per type: the other one, if any.
  const other = live.find(({cardType}) => cardType !== self.cardType);

  const kept = (blocks ?? []).filter(({type}) => type !== 'actions');
  let metadata = JSON.stringify({cardId, responseUrl, blocks: kept});
  // Slack's limit; without the blocks the message just loses its text.
  if (metadata.length > 3000) {
    metadata = JSON.stringify({cardId, responseUrl});
  }

  await slackApiRequest('views.open', {
    trigger_id: triggerId,
    view: {
      type: 'modal',
      callback_id: LOST_CARD_VIEW,
      private_metadata: metadata,
      title: {type: 'plain_text', text: 'CrewCard deaktivieren'},
      submit: {type: 'plain_text', text: 'Deaktivieren'},
      close: {type: 'plain_text', text: 'Abbrechen'},
      blocks: [
        {
          type: 'section',
          text: {
            type: 'mrkdwn',
            text: `${capitalize(cardLabel(self))} von *${holderName(card.holder)}* deaktivieren? Deaktivierte CrewCards funktionieren an den Kassen nicht mehr, ein Wallet-Pass wird auf dem iPhone ungültig. Das lässt sich nicht rückgängig machen.`,
          },
        },
        ...(other
          ? [
              {
                type: 'input',
                block_id: SCOPE_ACTION,
                label: {
                  type: 'plain_text',
                  text: `${holderName(card.holder)} hat auch ${cardLabel(other, {article: true})}.`,
                },
                element: {
                  type: 'radio_buttons',
                  action_id: SCOPE_ACTION,
                  initial_option: scopeOption('this', self),
                  options: [
                    scopeOption('this', self),
                    scopeOption('all', self),
                  ],
                },
              },
            ]
          : []),
      ],
    },
  });
}

function scopeOption(scope: 'this' | 'all', self: {cardType: string}) {
  const text =
    scope === 'all'
      ? 'Physische CrewCard und Wallet-Pass'
      : self.cardType === CrewCardType.APPLE_WALLET
        ? 'Nur den Wallet-Pass'
        : 'Nur die physische CrewCard';
  return {text: {type: 'plain_text', text}, value: scope};
}

/**
 * The modal's submission: suspends the card (or all of the holder's) and puts
 * who did it in place of the message's button.
 */
export async function handleLostCardSubmission({
  userId,
  privateMetadata,
  scope,
}: {
  userId: string;
  privateMetadata: string;
  /** The radio choice; absent when the holder had only this card. */
  scope: string | undefined;
}) {
  const {cardId, responseUrl, blocks} = JSON.parse(privateMetadata) as {
    cardId: string;
    responseUrl: string;
    blocks?: SlackBlock[];
  };
  const suspended = await suspendLostCards(cardId, {
    allOfHolder: scope === 'all',
  });
  const note =
    suspended.length > 0
      ? `🚫 <@${userId}> hat ${suspended.map((card) => cardLabel(card)).join(' und ')} deaktiviert.`
      : ALREADY_SUSPENDED;
  await replaceButton(responseUrl, blocks, note);
}

/**
 * Suspends a card as `lost` from the crew dashboard (or all of its holder's,
 * see `suspendLostCards`), and posts who did it to #crewcards: there's no
 * Slack message with a button to note it in. A failed post doesn't fail the
 * suspension. Returns how many cards it suspended.
 */
export async function suspendCardsFromDashboard({
  userId,
  cardId,
  allOfHolder,
}: {
  /** The crew member's Slack id. */
  userId: string;
  cardId: string;
  allOfHolder: boolean;
}) {
  const card = await cardWithHolderCards(cardId);
  const suspended = await suspendLostCards(cardId, {allOfHolder});
  if (card && suspended.length > 0) {
    const text = `🚫 <@${userId}> hat ${suspended.map((c) => cardLabel(c)).join(' und ')} von *${holderName(card.holder)}* im Dashboard deaktiviert.`;
    await sendMessage({channel: SlackChannel.crewcards, text}).catch((e) =>
      console.error('[crewcard] #crewcards post failed', e),
    );
  }
  return suspended.length;
}
