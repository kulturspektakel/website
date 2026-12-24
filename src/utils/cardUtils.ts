import {addDays, differenceInDays, isBefore, subDays} from 'date-fns';
import {CardActivity} from '../components/kultcard/CardActivities';
import {badgeConfig} from './badgeConfig';
import {locale, timeZone} from './dateUtils';

/** What one Pfand on a KultCard is worth, in cents. */
export const DEPOSIT_VALUE = 200;

export function byteArrayToString(bytes: Uint8Array) {
  return [...bytes]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

/** A card id (uppercase hex) as shown to people: `A1:23:45:…`. */
export function formatSerial(hex: string): string {
  return hex.match(/.{1,2}/g)?.join(':') ?? hex;
}

/**
 * A CrewCard's last valid day for messages ("gültig bis einschließlich …"):
 * the card runs out at the start of `validUntil`.
 */
export function formatLastValidDay(validUntil: Date): string {
  return subDays(validUntil, 1).toLocaleDateString(locale, {
    weekday: 'long',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone,
  });
}

export function stringToByteArray(str: string) {
  return new Uint8Array(str.match(/.{1,2}/g)!.map((b) => parseInt(b, 16)));
}

// CrewCard validity is stored on the card (and in its link) as a uint16 count
// of days since this epoch.
// Epoch starts at 02.01.2025 04:00:00 UTC
// Using UTC-04:00 as time zone, so cards are valid until 06:00 (UTC+02:00, CEST) the next day
const START_OF_EPOCH = new Date(2025, 0, 2, 4);
export function kultEpochToDate(epoch: number): Date {
  return addDays(START_OF_EPOCH, epoch);
}

// The first epoch day boundary after `date`.
export function dateToKultEpoch(date: Date): number {
  if (isBefore(date, START_OF_EPOCH)) {
    return differenceInDays(date, START_OF_EPOCH);
  }
  return differenceInDays(date, START_OF_EPOCH) + 1;
}

// The inverse of `kultEpochToDate`, for a date exactly on an epoch day boundary
// (a stored `validUntil`). Unlike `dateToKultEpoch`, which rounds up to the next
// boundary, this throws for any other date.
export function kultEpochOfDate(date: Date): number {
  const epoch = differenceInDays(date, START_OF_EPOCH);
  if (kultEpochToDate(epoch).getTime() !== date.getTime()) {
    throw new Error(`${date.toISOString()} isn't a kult epoch day boundary`);
  }
  return epoch;
}

// Whether the card's stored counter is behind the latest transaction in the
// DB, i.e. bookings happened after the card was last scanned. Must be evaluated
// on the raw query result (ordered by counter desc) before
// transformCardAvtivities, which mutates the array and removes newer entries.
export function hasNewerTransactions(
  transactions: Array<{counter: number | null}>,
  counter: number,
): boolean {
  return transactions.length > 0 && transactions[0].counter! > counter;
}

export function transformCardAvtivities(
  transactions: Array<{
    balanceAfter: number;
    balanceBefore: number;
    depositAfter: number;
    depositBefore: number;
    counter: number | null;
    cardId: string;
    transactionType: string;
    order: {
      createdAt: Date;
      orderItems: Array<{
        amount: number;
        name: string;
        productList: {name: string; emoji: string | null} | null;
      }>;
    } | null;
    deviceLog: {deviceTime: Date};
  }>,
  counter: number,
  balance: number,
  deposit: number,
): Array<CardActivity> {
  // remove eveything after the current counter value
  const firstTransactionIndex = transactions.findIndex(
    (t) => t.counter! <= counter,
  );
  if (firstTransactionIndex > 0) {
    transactions.splice(0, firstTransactionIndex);
  }
  // remove everything before last cashout
  const cashout = transactions.findIndex(
    (t) => t.transactionType === 'Cashout' || t.transactionType === 'Donation',
  );
  if (cashout > -1) {
    transactions.length = cashout;
  }

  if (transactions.length === 0) {
    return [];
  }

  const cardActivities: Array<CardActivity> = [];
  let numberOfMissingTransactions = 0;
  for (
    let c = counter;
    c >= transactions[transactions.length - 1].counter!;
    c--
  ) {
    const transaction = transactions.find((t) => t.counter === c);
    if (transaction?.transactionType === 'Repair') {
      // don't count repairs as missing transactions
      continue;
    }
    if (!transaction) {
      numberOfMissingTransactions++;
      continue;
    }

    if (numberOfMissingTransactions > 0) {
      cardActivities.push({
        type: 'missing',
        numberOfMissingTransactions,
        balanceAfter: balance,
        depositAfter: deposit,
        balanceBefore: transaction.balanceAfter,
        depositBefore: transaction.depositAfter,
      });

      numberOfMissingTransactions = 0;
    }

    deposit = transaction.depositBefore;
    balance = transaction.balanceBefore;

    if (transaction.order) {
      cardActivities.push({
        type: 'order',
        productList:
          transaction.order.orderItems?.[0].productList?.name ?? 'Unbekannt',
        emoji: transaction.order.orderItems?.[0].productList?.emoji ?? null,
        time: transaction.order.createdAt,
        items: transaction.order.orderItems.map((oi) => ({
          amount: oi.amount,
          name: oi.name,
        })),
        cardChange: {
          balanceAfter: transaction.balanceAfter,
          balanceBefore: transaction.balanceBefore,
          depositAfter: transaction.depositAfter,
          depositBefore: transaction.depositBefore,
        },
      });
    } else if (
      transaction.transactionType === 'Charge' ||
      transaction.transactionType === 'TopUp'
    ) {
      cardActivities.push({
        type: 'generic',
        balanceAfter: transaction.balanceAfter,
        balanceBefore: transaction.balanceBefore,
        depositAfter: transaction.depositAfter,
        depositBefore: transaction.depositBefore,
        transactionType: transaction.transactionType,
        time: transaction.deviceLog.deviceTime,
      });
    }
  }
  // numberOfMissingTransactions might be > 0, but we don't know what
  // happened before, so we can't add another missing transaction at the end

  return cardActivities;
}

export const validateSearch = (search: {badge?: string}) => {
  if (search.badge && search.badge in badgeConfig) {
    return search as {badge: keyof typeof badgeConfig};
  }
};
