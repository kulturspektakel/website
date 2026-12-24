import {HStack, Table, Text} from '@chakra-ui/react';
import {formatCents} from '../../utils/currency';
import {eventYear} from '../../utils/salesFilter';
import type {SalesEvent} from './SalesFilterBar';
import {Growth, numberFormat, SkeletonCell} from './SalesTable';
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

const ROWS: {
  sign: string;
  label: string;
  description: string;
  value: (f: MoneyFlow) => number;
  /** Printed small under the amount. */
  note?: (f: MoneyFlow) => string;
  /** The balance line that closes the sum. */
  total?: boolean;
}[] = [
  {
    sign: '',
    label: 'Bereits auf Karten',
    description:
      'Guthaben und Pfand auf den Karten vor ihrer ersten Nutzung im Zeitraum',
    value: (f) => f.carryIn,
    note: (f) => `${numberFormat.format(f.cardsWithMoney)} Karten`,
  },
  {
    sign: '+',
    label: 'Aufladungen',
    description: 'Bar oder per Kartenzahlung aufgeladen',
    value: (f) => f.topUps,
  },
  {
    sign: '−',
    label: 'Verkäufe',
    description: 'Produkte aus der Produktliste, ohne Pfand',
    value: (f) => f.orders,
  },
  {
    sign: '−',
    label: 'Verkäufe (manuell)',
    description: 'Betrag eingetippt statt Produkte gewählt',
    value: (f) => f.unlinkedCharges,
  },
  {
    sign: '−',
    label: 'Auszahlungen',
    description: 'Guthaben und Pfand, bar zurückgegeben',
    value: (f) => f.cashouts,
  },
  {
    sign: '−',
    label: 'Spenden',
    description: 'Guthaben und Pfand, gespendet statt ausgezahlt',
    value: (f) => f.donations,
  },
  {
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
    sign: '=',
    label: 'Restguthaben',
    description: 'Guthaben und Pfand, das am Ende noch auf den Karten lag',
    value: (f) => f.remaining,
    total: true,
  },
];

/**
 * The money flow as a statement: what was on the cards, plus top-ups, minus
 * what left them, equals what's left. A column per picked
 * festival (newest first); when comparing, each amount has its change against
 * the next-older festival below it. Balance changes no logged transaction
 * accounts for are a row of their own ("Nicht erfasst"), so the sum still
 * closes on what's left.
 */
export function MoneyFlowTable({
  flows,
  events,
  pending,
}: {
  flows: ReadonlyMap<string, MoneyFlow>;
  events: SalesEvent[];
  /** `flows` is from the previous filter while the new one loads. */
  /** Festivals whose numbers are still loading (see `pendingEventIds`). */
  pending?: ReadonlySet<string>;
}) {
  // A festival missing from `flows` had no transactions, unless it's still
  // loading.
  const flowOf = (eventId: string) =>
    pending?.has(eventId) ? undefined : (flows.get(eventId) ?? NO_FLOW);

  return (
    <Table.ScrollArea borderWidth="1px" borderRadius="md">
      <Table.Root size="sm">
        <Table.Header>
          <Table.Row>
            <Table.ColumnHeader w="8" pe="0" />
            <Table.ColumnHeader>Geldfluss</Table.ColumnHeader>
            {events.map((e) => (
              // Fits 182.394,02 €.
              <Table.ColumnHeader key={e.id} textAlign="end" w="32" minW="32">
                {eventYear(e.start)}
              </Table.ColumnHeader>
            ))}
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {ROWS.map((row) => (
            <Table.Row
              key={row.label}
              fontWeight={row.total ? 'semibold' : undefined}
              // The total closes the sum, like a statement's balance line.
              borderTopWidth={row.total ? '2px' : undefined}
              verticalAlign="top"
            >
              <Table.Cell w="8" pe="0" textAlign="center" color="fg.muted">
                <span aria-hidden>{row.sign}</span>
              </Table.Cell>
              <Table.Cell minW="44">
                {row.label}
                {/* The scroll area keeps cells on one line; the explanation
                    wraps instead of widening the table. */}
                <Text
                  fontSize="xs"
                  fontWeight="normal"
                  color="fg.muted"
                  whiteSpace="normal"
                >
                  {row.description}
                </Text>
              </Table.Cell>
              {events.map((e, i) => {
                const flow = flowOf(e.id);
                const prev = events[i + 1] && flowOf(events[i + 1].id);
                if (!flow) return <SkeletonCell key={e.id} w="20" />;
                return (
                  <Table.Cell key={e.id} textAlign="end">
                    {formatCents(row.value(flow))}
                    {(row.note || prev) && (
                      // One line under the amount: the note, then the change,
                      // so the changes line up at the end in every row.
                      <HStack
                        justify="flex-end"
                        gap="2"
                        fontSize="xs"
                        fontWeight="normal"
                      >
                        {row.note && (
                          <Text color="fg.muted">{row.note(flow)}</Text>
                        )}
                        {prev && (
                          <Growth
                            current={row.value(flow)}
                            previous={row.value(prev)}
                          />
                        )}
                      </HStack>
                    )}
                  </Table.Cell>
                );
              })}
            </Table.Row>
          ))}
        </Table.Body>
      </Table.Root>
    </Table.ScrollArea>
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
  const line = (label: string, value: (f: MoneyFlow) => number) => {
    const row: ExportRow = {Posten: label};
    for (const e of events) {
      row[eventYear(e.start)] = value(flows.get(e.id) ?? NO_FLOW);
    }
    return row;
  };
  return [
    ...ROWS.map((r) => line(r.label, (f) => r.value(f) / 100)),
    line('Karten mit Guthaben vor erster Nutzung', (f) => f.cardsWithMoney),
  ];
}
