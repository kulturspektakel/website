import {beforeEach, expect, test, vi} from 'vitest';

const {suspendLostCard, postResponseUrl} = vi.hoisted(() => ({
  suspendLostCard: vi.fn(),
  postResponseUrl: vi.fn(),
}));
vi.mock('../crewCards.server', () => ({suspendLostCard}));
vi.mock('../slack.server', () => ({postResponseUrl}));

const {handleLostCardAction, lostCardActions, LOST_CARD_ACTION} =
  await import('./crewCardLost');

const section = {type: 'section', text: {type: 'mrkdwn', text: 'Karte …'}};
const click = {
  cardId: 'card-1',
  userId: 'UADMIN',
  responseUrl: 'https://hooks.slack.com/response',
  blocks: [section, lostCardActions('card-1')],
};

beforeEach(() => {
  vi.clearAllMocks();
});

test('the button carries the card row id and asks first', () => {
  const [button] = lostCardActions('card-1').elements;
  expect(button).toMatchObject({
    action_id: LOST_CARD_ACTION,
    value: 'card-1',
    style: 'danger',
  });
  expect(button.confirm).toBeDefined();
});

test('suspends the card and replaces the button with who did it', async () => {
  suspendLostCard.mockResolvedValue({
    id: 'card-1',
    serial: Buffer.from([0xa1, 1, 2, 3, 4, 5, 6]),
    cardType: 'APPLE_WALLET',
    holderId: 'holder-1',
  });
  await handleLostCardAction(click);

  expect(suspendLostCard).toHaveBeenCalledWith('card-1');
  const [url, body] = postResponseUrl.mock.calls[0];
  expect(url).toBe(click.responseUrl);
  expect(body.replace_original).toBe('true');
  expect(body.blocks[0]).toEqual(section);
  expect(body.blocks.some(({type}: {type: string}) => type === 'actions')).toBe(
    false,
  );
  expect(body.text).toContain('<@UADMIN>');
  expect(body.text).toContain('Wallet-CrewCard `A1:01:02:03:04:05:06`');
});

test('says so when the card was already suspended', async () => {
  suspendLostCard.mockResolvedValue(undefined);
  await handleLostCardAction(click);
  const [, body] = postResponseUrl.mock.calls[0];
  expect(body.text).toBe('Diese CrewCard war schon deaktiviert.');
  expect(body.blocks.some(({type}: {type: string}) => type === 'actions')).toBe(
    false,
  );
});
