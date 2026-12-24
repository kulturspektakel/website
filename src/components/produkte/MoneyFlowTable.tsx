import {formatCents} from '../../utils/currency';
import {MetricsTable, metricsExport, type MetricRow} from './MetricsTable';
import type {SalesEvent} from './SalesFilterBar';
import {numberFormat} from './SalesTable';
import type {ExportRow} from './SectionHeading';

/**
 * Where the money on the cards came from and went during one festival, in
 * cents. Pfand counts at its value throughout. It balances:
 * carryIn + topUps = orders + unlinkedCharges + cashouts + donations +
 * unrecorded + remaining. Unrecorded (the "Nicht erfasst" row) is derived
 * from the others: balance changes no logged transaction accounts for, from
 * transactions that broke off before they were logged (a later repair takes
 * over whatever the card then holds) or were never uploaded (the card's
 * counter skips).
 */
export type MoneyFlow = {
  /**
   * On the cards before their first transaction in the window: mostly from
   * earlier years, but also earlier the same festival when the window is
   * narrowed, money loaded outside the system (cards sold with money on them),
   * and whatever un-uploaded earlier transactions loaded.
   */
  carryIn: number;
  /** How many cards `carryIn` was on (CrewCards not counted). */
  cardsWithMoney: number;
  topUps: number;
  /** Spent at the stands, by charges with an order (Pfand nets out). */
  orders: number;
  /** Charged by hand, without an order, so no Bude is known. */
  unlinkedCharges: number;
  /** Paid back in cash, Pfand included. */
  cashouts: number;
  donations: number;
  /** On the cards after their last transaction. */
  remaining: number;
};

const NO_FLOW: MoneyFlow = {
  carryIn: 0,
  cardsWithMoney: 0,
  topUps: 0,
  orders: 0,
  unlinkedCharges: 0,
  cashouts: 0,
  donations: 0,
  remaining: 0,
};

const euros = {format: formatCents, exportValue: (n: number) => n / 100};

const ROWS: MetricRow<MoneyFlow>[] = [
  {
    ...euros,
    sign: '',
    label: 'Bereits auf Karten',
    description:
      'Guthaben und Pfand auf den Karten vor ihrer ersten Nutzung im Zeitraum',
    value: (f) => f.carryIn,
    note: (f) => `${numberFormat.format(f.cardsWithMoney)} Karten`,
  },
  {
    ...euros,
    sign: '+',
    label: 'Aufladungen',
    description: 'Bar oder per Kartenzahlung aufgeladen',
    value: (f) => f.topUps,
  },
  {
    ...euros,
    sign: '−',
    label: 'Verkäufe',
    description: 'Produkte aus der Produktliste, ohne Pfand',
    value: (f) => f.orders,
  },
  {
    ...euros,
    sign: '−',
    label: 'Verkäufe (manuell)',
    description: 'Betrag eingetippt statt Produkte gewählt',
    value: (f) => f.unlinkedCharges,
  },
  {
    ...euros,
    sign: '−',
    label: 'Auszahlungen',
    description: 'Guthaben und Pfand, bar zurückgegeben',
    value: (f) => f.cashouts,
  },
  {
    ...euros,
    sign: '−',
    label: 'Spenden',
    description: 'Guthaben und Pfand, gespendet statt ausgezahlt',
    value: (f) => f.donations,
  },
  {
    ...euros,
    sign: '−',
    label: 'Nicht erfasst',
    description:
      'Guthabenänderungen ohne erfasste Buchung – abgebrochene oder nie hochgeladene Buchungen und Reparaturen',
    value: (f) =>
      f.carryIn +
      f.topUps -
      f.orders -
      f.unlinkedCharges -
      f.cashouts -
      f.donations -
      f.remaining,
  },
  {
    ...euros,
    sign: '=',
    label: 'Restguthaben',
    description: 'Guthaben und Pfand, das am Ende noch auf den Karten lag',
    value: (f) => f.remaining,
    total: true,
  },
];

/**
 * The money flow as a statement (see `MetricsTable`): what was on the cards,
 * plus top-ups, minus what left them, equals what's left. Balance changes no
 * logged transaction accounts for are a row of their own ("Nicht erfasst"),
 * so the sum still closes on what's left.
 */
export function MoneyFlowTable({
  flows,
  events,
  pending,
}: {
  flows: ReadonlyMap<string, MoneyFlow>;
  events: SalesEvent[];
  /** Festivals whose numbers are still loading (see `pendingEventIds`). */
  pending?: ReadonlySet<string>;
}) {
  return (
    <MetricsTable
      title="Geldfluss"
      rows={ROWS}
      values={flows}
      empty={NO_FLOW}
      events={events}
      pending={pending}
    />
  );
}

/**
 * The table as rows to copy: each line in euros per festival, plus the count
 * of cards that had money on them.
 */
export function moneyFlowExport(
  flows: ReadonlyMap<string, MoneyFlow>,
  events: SalesEvent[],
): ExportRow[] {
  return metricsExport(
    [
      ...ROWS,
      {
        label: 'Karten mit Guthaben vor erster Nutzung',
        description: '',
        value: (f) => f.cardsWithMoney,
      },
    ],
    flows,
    NO_FLOW,
    events,
    'Posten',
  );
}
