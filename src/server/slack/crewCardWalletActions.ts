import {CrewCardType} from '../../utils/enums';

/**
 * The `/crewcard` reply's buttons (slack/crewCard.ts), by the wallet card type
 * they issue. Not in crewCard.ts, whose route lazy-loads it: such a module
 * may only export functions.
 */
export const CREW_CARD_WALLET_ACTIONS = {
  [CrewCardType.APPLE_WALLET]: 'crewcard-wallet-apple',
  [CrewCardType.GOOGLE_WALLET]: 'crewcard-wallet-google',
} as const;
