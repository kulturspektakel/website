import {fetchUser, postResponseUrl, sendMessage} from '../slack.server';
import {upsertViewer} from '../upsertViewer.server';
import {walletCardFor} from '../crewCards.server';
import {signPassDownloadToken} from '../crewCardPassToken.server';
import {SlackChannel} from '../../utils/slackChannels';
import {
  byteArrayToString,
  formatLastValidDay,
  formatSerial,
} from '../../utils/cardUtils';
import {isAppleWalletConfigured} from '../appleWallet/pass.server';
import {isGoogleWalletConfigured} from '../googleWallet/client.server';
import {crewCardInfoMrkdwn} from '../../utils/crewCardInfo';
import {CrewCardType, type WalletCardType} from '../../utils/enums';
import {lostCardActions} from './crewCardLost';
import {CREW_CARD_WALLET_ACTIONS} from './crewCardWalletActions';

const WALLETS = [
  {
    cardType: CrewCardType.APPLE_WALLET,
    name: 'Apple Wallet',
    // In compounds: "Apple-Wallet-CrewCard".
    compound: 'Apple-Wallet',
    device: 'iPhone',
    configured: isAppleWalletConfigured,
  },
  {
    cardType: CrewCardType.GOOGLE_WALLET,
    name: 'Google Wallet',
    compound: 'Google-Wallet',
    device: 'Android-Handy',
    configured: isGoogleWalletConfigured,
  },
] as const;

/**
 * The `/crewcard` slash command: asks (ephemerally) which wallet the calling
 * Slack user wants their CrewCard in. Nothing is issued until they pick one
 * (`handleCrewCardWalletChoice`); only configured wallets are offered.
 */
export async function handleCrewCardCommand(): Promise<Response> {
  const wallets = WALLETS.filter(({configured}) => configured());
  if (wallets.length === 0) {
    return Response.json({
      text: '⚠️ Wallet-CrewCards sind gerade nicht verfügbar.',
    });
  }
  const text = 'In welche Wallet soll deine CrewCard?';
  return Response.json({
    text,
    blocks: [
      {type: 'section', text: {type: 'mrkdwn', text}},
      {
        type: 'actions',
        elements: wallets.map(({cardType, name}) => ({
          type: 'button',
          text: {type: 'plain_text', text: name},
          action_id: CREW_CARD_WALLET_ACTIONS[cardType],
        })),
      },
    ],
  });
}

/**
 * A wallet picked in the `/crewcard` reply: hands the Slack user their wallet
 * card of that type and replaces the reply with the link that adds it, for
 * its first minutes (the download token's lifetime).
 *
 * A live, unexpired card of that type is handed out again (new phone, deleted
 * pass): nothing is issued or suspended. Otherwise a new one is issued, valid
 * until the day after the next Kulturspektakel; an expired one is replaced.
 * Cards of other types are left alone either way.
 */
export async function handleCrewCardWalletChoice({
  userId,
  cardType,
  responseUrl,
}: {
  userId: string;
  cardType: WalletCardType;
  responseUrl: string;
}): Promise<void> {
  const reply = (text: string) =>
    postResponseUrl(responseUrl, {replace_original: 'true', text});

  const slackUser = await fetchUser(userId);
  if (!slackUser) {
    throw new Error('Slack user not found');
  }
  const viewer = await upsertViewer(slackUser);

  const result = await walletCardFor(viewer.id, cardType, new Date());
  if (!result.ok) {
    await reply(`⚠️ CrewCard wurde nicht erstellt: ${result.error}`);
    return;
  }
  const wallet = WALLETS.find((w) => w.cardType === cardType)!;
  const {card, pageToken} = result;
  const replaced = 'issued' in result && result.issued.replaced;
  const validThrough = formatLastValidDay(card.validUntil);

  if ('issued' in result) {
    // The channel's record of every card, like the enrollment message for
    // physical cards. A failed post doesn't fail the choice: the card exists.
    let channelText = `<@${userId}> hat sich die ${wallet.compound}-CrewCard \`${formatSerial(byteArrayToString(result.card.serial))}\` erstellt. Gültig bis einschließlich ${validThrough}.`;
    if (replaced) {
      channelText += `\nDie bisherige ${wallet.compound}-CrewCard für diese Person wurde deaktiviert.`;
    }
    await sendMessage({
      channel: SlackChannel.crewcards,
      text: channelText,
      blocks: [
        {type: 'section', text: {type: 'mrkdwn', text: channelText}},
        lostCardActions(result.card.id),
      ],
    }).catch((e) => console.error('[crewcard] #crewcards post failed', e));
  }

  // Apple: the holder page, which adds the pass when opened with `?pass=`.
  // Google: the route that creates the Wallet object and goes on to Google.
  // A titled link (Slack's `<url|title>`) rather than the long URL.
  const token = signPassDownloadToken(card.id);
  const url =
    cardType === CrewCardType.APPLE_WALLET
      ? `https://www.kulturspektakel.de/crewcard/${pageToken}?pass=${token}`
      : `https://www.kulturspektakel.de/api/crewcard/wallet/google/${token}`;
  let text = `Deine CrewCard ist gültig bis einschließlich ${validThrough}.\n`;
  text += `<${url}|Zu ${wallet.name} hinzufügen> (öffne den Link innerhalb von 5 Minuten auf deinem ${wallet.device})`;
  if (replaced) {
    text += `\nDeine bisherige ${wallet.compound}-CrewCard wurde deaktiviert.`;
  }
  if ('issued' in result) {
    text += `\n\n${crewCardInfoMrkdwn()}`;
  }
  await reply(text);
}
