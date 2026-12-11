import {beforeEach, describe, expect, test, vi} from 'vitest';

const {
  cardWithHolderCards,
  suspendLostCards,
  postResponseUrl,
  slackApiRequest,
} = vi.hoisted(() => ({
  cardWithHolderCards: vi.fn(),
  suspendLostCards: vi.fn(),
  postResponseUrl: vi.fn(),
  slackApiRequest: vi.fn(),
}));
vi.mock('../crewCards.server', () => ({cardWithHolderCards, suspendLostCards}));
vi.mock('../slack.server', () => ({postResponseUrl, slackApiRequest}));

const {
  handleLostCardSubmission,
  lostCardActions,
  openLostCardModal,
  LOST_CARD_ACTION,
  LOST_CARD_VIEW,
} = await import('./crewCardLost');

const section = {type: 'section', text: {type: 'mrkdwn', text: 'Karte …'}};
const click = {
  cardId: 'wallet-1',
  triggerId: 'trigger',
  responseUrl: 'https://hooks.slack.com/response',
  blocks: [section, lostCardActions('wallet-1')],
};

const wallet = {
  id: 'wallet-1',
  serial: Buffer.from([0xa1, 1, 2, 3, 4, 5, 6]),
  cardType: 'APPLE_WALLET',
  validUntil: new Date('2099-07-27T04:00:00Z'),
};
const chip = {
  id: 'chip-1',
  serial: Buffer.from([0x53, 1, 2, 3, 4, 5, 6]),
  cardType: 'PHYSICAL',
  validUntil: new Date('2020-07-31T04:00:00Z'),
};
const holderWith = (...crewCards: Array<typeof wallet>) => ({
  id: 'wallet-1',
  suspendedAt: null,
  holder: {nickname: null, viewer: {displayName: 'Erika'}, crewCards},
});

const openedView = () => slackApiRequest.mock.calls[0][1].view;
const posted = () => postResponseUrl.mock.calls[0][1];
const hasButton = (body: {blocks: Array<{type: string}>}) =>
  body.blocks.some(({type}) => type === 'actions');

beforeEach(() => {
  vi.clearAllMocks();
  slackApiRequest.mockResolvedValue({ok: true});
});

test('the button carries the card row id', () => {
  expect(lostCardActions('wallet-1').elements[0]).toMatchObject({
    action_id: LOST_CARD_ACTION,
    value: 'wallet-1',
    style: 'danger',
  });
});

describe('openLostCardModal', () => {
  test('just confirms when the holder has only this card', async () => {
    cardWithHolderCards.mockResolvedValue(holderWith(wallet));
    await openLostCardModal(click);
    const view = openedView();
    expect(view.callback_id).toBe(LOST_CARD_VIEW);
    expect(view.blocks).toHaveLength(1);
    expect(view.blocks[0].text.text).toContain(
      'Wallet-Pass `A1:01:02:03:04:05:06` von *Erika*',
    );
    // The message without its button, for the submission to restore.
    expect(JSON.parse(view.private_metadata)).toEqual({
      cardId: 'wallet-1',
      responseUrl: click.responseUrl,
      blocks: [section],
    });
  });

  test('offers this one or both when the holder has another card', async () => {
    cardWithHolderCards.mockResolvedValue(holderWith(chip, wallet));
    await openLostCardModal(click);
    const {label, element} = openedView().blocks[1];
    expect(label.text).toBe(
      'Erika hat auch eine physische CrewCard `53:01:02:03:04:05:06` (abgelaufen).',
    );
    expect(element.initial_option.value).toBe('this');
    expect(
      element.options.map((o: {value: string; text: {text: string}}) => [
        o.value,
        o.text.text,
      ]),
    ).toEqual([
      ['this', 'Nur den Wallet-Pass'],
      ['all', 'Physische CrewCard und Wallet-Pass'],
    ]);
  });

  test('from the physical card, the first option is that one', async () => {
    cardWithHolderCards.mockResolvedValue({
      ...holderWith(chip, wallet),
      id: 'chip-1',
    });
    await openLostCardModal({...click, cardId: 'chip-1'});
    expect(openedView().blocks[1].element.options[0].text.text).toBe(
      'Nur die physische CrewCard',
    );
  });

  test('no modal for a card that is no longer live', async () => {
    cardWithHolderCards.mockResolvedValue(holderWith(chip));
    await openLostCardModal(click);
    expect(slackApiRequest).not.toHaveBeenCalled();
    expect(posted().text).toBe('Diese CrewCard war schon deaktiviert.');
    expect(hasButton(posted())).toBe(false);
  });
});

describe('handleLostCardSubmission', () => {
  const privateMetadata = JSON.stringify({
    cardId: 'wallet-1',
    responseUrl: click.responseUrl,
    blocks: [section],
  });

  test('suspends only the card by default', async () => {
    suspendLostCards.mockResolvedValue([wallet]);
    await handleLostCardSubmission({
      userId: 'UADMIN',
      privateMetadata,
      scope: undefined,
    });
    expect(suspendLostCards).toHaveBeenCalledWith('wallet-1', {
      allOfHolder: false,
    });
    expect(posted().blocks[0]).toEqual(section);
    expect(hasButton(posted())).toBe(false);
    expect(posted().text).toBe(
      '🚫 <@UADMIN> hat Wallet-Pass `A1:01:02:03:04:05:06` deaktiviert.',
    );
  });

  test('suspends all of the holder’s cards when chosen', async () => {
    suspendLostCards.mockResolvedValue([wallet, chip]);
    await handleLostCardSubmission({
      userId: 'UADMIN',
      privateMetadata,
      scope: 'all',
    });
    expect(suspendLostCards).toHaveBeenCalledWith('wallet-1', {
      allOfHolder: true,
    });
    expect(posted().text).toContain(
      ' und physische CrewCard `53:01:02:03:04:05:06`',
    );
  });

  test('says so when nothing was live anymore', async () => {
    suspendLostCards.mockResolvedValue([]);
    await handleLostCardSubmission({
      userId: 'UADMIN',
      privateMetadata,
      scope: 'all',
    });
    expect(posted().text).toBe('Diese CrewCard war schon deaktiviert.');
  });
});
