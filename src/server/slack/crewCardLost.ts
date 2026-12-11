import {postResponseUrl} from '../slack.server';
import {suspendLostCard} from '../crewCards.server';
import {byteArrayToString, formatSerial} from '../../utils/cardUtils';
import {CrewCardType} from '../../utils/enums';

export const LOST_CARD_ACTION = 'suspend-lost-crew-card';

/**
 * The "Deaktivieren" button for #crewcards messages that announce a
 * holder's card (the wallet issuance, a physical card's assignment). `cardId`
 * is the CrewCard row's id, so the button only ever hits that issuance, not a
 * later card on the same chip.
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
        confirm: {
          title: {type: 'plain_text', text: 'CrewCard deaktivieren?'},
          text: {
            type: 'mrkdwn',
            text: 'Die CrewCard funktioniert danach an den Kassen nicht mehr, eine Wallet-CrewCard wird auf dem iPhone ungültig. Das lässt sich nicht rückgängig machen.',
          },
          confirm: {type: 'plain_text', text: 'Deaktivieren'},
          deny: {type: 'plain_text', text: 'Abbrechen'},
        },
      },
    ],
  };
}

type SlackBlock = {type: string};

/**
 * The button's click: suspends the card as `lost` and replaces the message's
 * button with who did it (or, if the card wasn't live anymore, says so).
 */
export async function handleLostCardAction({
  cardId,
  userId,
  responseUrl,
  blocks,
}: {
  cardId: string;
  userId: string;
  responseUrl: string;
  /** The message's blocks, to keep everything but the button. */
  blocks: SlackBlock[] | undefined;
}) {
  const card = await suspendLostCard(cardId);
  const kept = (blocks ?? []).filter(({type}) => type !== 'actions');
  const note = card
    ? `🚫 <@${userId}> hat die ${card.cardType === CrewCardType.APPLE_WALLET ? 'Wallet-' : ''}CrewCard \`${formatSerial(byteArrayToString(card.serial))}\` deaktiviert.`
    : 'Diese CrewCard war schon deaktiviert.';
  await postResponseUrl(responseUrl, {
    replace_original: 'true',
    text: note,
    blocks: [
      ...kept,
      {type: 'context', elements: [{type: 'mrkdwn', text: note}]},
    ],
  });
}
