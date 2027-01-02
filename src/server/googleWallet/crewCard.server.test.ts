import {beforeEach, describe, expect, test, vi} from 'vitest';
import {encodeCrewCardPayload} from '../../utils/decodePayload';
import {kultEpochToDate} from '../../utils/cardUtils';

const {patchGoogleWallet, addGoogleWalletMessage} = vi.hoisted(() => ({
  patchGoogleWallet: vi.fn(),
  addGoogleWalletMessage: vi.fn(),
}));
vi.mock('./client.server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./client.server')>()),
  patchGoogleWallet,
  addGoogleWalletMessage,
}));

const {crewCardGoogleWalletObject, updateCrewCardGoogleWallet} =
  await import('./crewCard.server');

const card = {
  id: 'card-1',
  serial: Buffer.from('A1000000000001', 'hex'),
  validUntil: kultEpochToDate(2000),
  suspendedAt: null,
};
const fields = {
  eventId: 'kult2027',
  holderName: 'Erika Mustermann',
  privileged: true,
  bookingsTotal: 2350,
  badges: 2,
  message: 'Schichtplan ist online',
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('GOOGLE_WALLET_ISSUER_ID', '123');
});

describe('Google Wallet CrewCard', () => {
  test('mirrors the Apple pass and carries its NFC payload for Smart Tap', () => {
    const object = crewCardGoogleWalletObject(card, fields);
    expect(object).toMatchObject({
      id: '123.card-1',
      classId: '123.crewcard',
      state: 'ACTIVE',
      subheader: {defaultValue: {value: 'KULT2027 · BONBUDE'}},
      header: {defaultValue: {value: 'Erika Mustermann'}},
      smartTapRedemptionValue: encodeCrewCardPayload(card.serial, 2000),
    });
    expect(object.textModulesData).toContainEqual({
      id: 'bookings',
      header: 'Buchungen',
      body: '23,50\u00a0€',
    });
    expect(
      crewCardGoogleWalletObject({...card, suspendedAt: new Date()}, fields)
        .state,
    ).toBe('INACTIVE');
  });

  test('an unsaved pass is skipped, a new message on a saved one notifies', async () => {
    patchGoogleWallet.mockResolvedValueOnce('missing');
    await updateCrewCardGoogleWallet(card, fields, {messageChanged: true});
    expect(addGoogleWalletMessage).not.toHaveBeenCalled();

    patchGoogleWallet.mockResolvedValueOnce('updated');
    await updateCrewCardGoogleWallet(card, fields, {messageChanged: true});
    expect(addGoogleWalletMessage).toHaveBeenCalledWith(
      'genericObject',
      '123.card-1',
      expect.objectContaining({body: 'Schichtplan ist online', notify: true}),
    );
  });
});
