import {createFileRoute, Link as RouterLink} from '@tanstack/react-router';
import {Container, Heading, Link, Stack, Text} from '@chakra-ui/react';
import {keepPreviousData, useQuery} from '@tanstack/react-query';
import {createServerFn} from '@tanstack/react-start';
import {eq, sql, type AnyColumn, type SQL} from 'drizzle-orm';
import {useMemo, useState} from 'react';
import {crewAuth} from '../server/crewAuth';
import {db} from '../server/db.server';
import {crewChipCardIds} from '../server/crewCards.server';
import {
  cardTransaction,
  deviceLog,
  order,
  orderItem,
  productList,
} from '../server/db/schema';
import {
  festivalWindows,
  freeUnits,
  freeValue,
  hourOf,
  paidOrders,
  revenue,
  units,
  type FestivalWindows,
} from '../server/salesWindows.server';
import {DEPOSIT_VALUE} from '../utils/cardUtils';
import {CardTransactionType} from '../utils/enums';
import {seo} from '../utils/seo';
import {
  SalesFilterBar,
  useSalesFilter,
  type SalesEvent,
} from '../components/produkte/SalesFilterBar';
import {Loading} from '../components/produkte/Loading';
import {
  pendingEventIds,
  salesFilterSchema,
  salesSearch,
  validateSalesSearch,
  type SalesFilter,
} from '../utils/salesFilter';
import {SalesTable, salesTableExport} from '../components/produkte/SalesTable';
import {SectionHeading} from '../components/produkte/SectionHeading';
import {CardsPerHour} from '../components/produkte/CardsPerHour';
import {
  MoneyFlowTable,
  moneyFlowExport,
} from '../components/produkte/MoneyFlowTable';

/**
 * Everything the page shows for a filter, in one call so auth and the
 * festival windows are looked up once: per festival and bude what it sold
 * (`buden`), and the cards' numbers (`perEvent`, `hourly`). Carries the
 * `filter` it's for, so the page can tell which festivals placeholder data
 * from a previous filter doesn't cover (see `pendingEventIds`).
 */
const getContactlessStats = createServerFn()
  .middleware([crewAuth])
  .validator(salesFilterSchema)
  .handler(async ({data}) => {
    const w = await festivalWindows(data);
    if (!w) return {filter: data, buden: [], perEvent: [], hourly: []};
    const [buden, perEvent, hourly] = await Promise.all([
      budeSales(w),
      cardsPerEvent(w),
      cardsPerHour(w),
    ]);
    return {filter: data, buden, perEvent, hourly};
  });

/**
 * Per festival and bude: units sold and how many were free, what the paid
 * ones brought in and the free ones would have cost, and the paid orders.
 * Items whose bude was deleted (`productListId` set null) are one "Ohne Bude"
 * row.
 */
function budeSales(w: FestivalWindows) {
  return db
    .select({
      eventId: w.eventId,
      key: sql<string>`coalesce(${orderItem.productListId}::text, '')`,
      label: sql<string>`coalesce(nullif(concat_ws(' ', ${productList.emoji}, ${productList.name}), ''), 'Ohne Bude')`,
      units,
      free: freeUnits,
      revenue,
      freeValue,
      orders: paidOrders,
    })
    .from(orderItem)
    .innerJoin(order, eq(order.id, orderItem.orderId))
    .innerJoin(w.relation, w.contains(order.createdAt))
    .leftJoin(productList, eq(productList.id, orderItem.productListId))
    .groupBy(
      w.eventId,
      orderItem.productListId,
      productList.emoji,
      productList.name,
    );
}

/**
 * Per picked festival, card counts and the money flow over the filter's
 * window (see `MoneyFlow`). Festivals without transactions are left out.
 *
 * A transaction is placed in a festival by its device log, but a card's
 * transactions are ordered by its own counter: device clocks are unreliable,
 * the counter isn't. Card counts leave out crew chips (`crewChipCardIds`);
 * the money counts them, as their top-ups are real money. Pfand counts at its
 * value, so a cashout's refunded Pfand is money out, and a Pfand charged or
 * returned at a stand only moves money within the card.
 */
function cardsPerEvent(w: FestivalWindows) {
  const seq = sequencedTransactions(w);
  // Money a type of transaction moved onto (+1) or off (-1) the cards.
  const moved = (
    type: CardTransactionType,
    sign: 1 | -1,
    extra: SQL = sql`true`,
  ) =>
    sql<number>`coalesce(${sign} * sum(${seq.after} - ${seq.before}) filter (where ${seq.type} = ${type} and ${extra}), 0)`.mapWith(
      Number,
    );
  const notCrew = sql`not ${seq.isCrew}`;

  return db
    .with(seq)
    .select({
      eventId: seq.eventId,
      used: sql<number>`count(distinct ${seq.cardId}) filter (where ${notCrew})`.mapWith(
        Number,
      ),
      cardsWithMoney:
        sql<number>`count(distinct ${seq.cardId}) filter (where ${notCrew} and ${seq.position} = 1 and ${seq.before} > 0)`.mapWith(
          Number,
        ),
      carryIn:
        sql<number>`coalesce(sum(${seq.before}) filter (where ${seq.position} = 1), 0)`.mapWith(
          Number,
        ),
      topUps: moved(CardTransactionType.TopUp, 1),
      // Charges with an order: what the Bude table counts.
      orders: moved(
        CardTransactionType.Charge,
        -1,
        sql`${seq.orderId} is not null`,
      ),
      // Charges without one still spent the money, they just can't be put
      // to a Bude. A Pfand returned at a stand is such a charge too, but
      // nets to 0, so what's left is money charged by hand.
      unlinkedCharges: moved(
        CardTransactionType.Charge,
        -1,
        sql`${seq.orderId} is null`,
      ),
      cashouts: moved(CardTransactionType.Cashout, -1),
      donations: moved(CardTransactionType.Donation, -1),
      remaining:
        sql<number>`coalesce(sum(${seq.after}) filter (where ${seq.positionFromEnd} = 1), 0)`.mapWith(
          Number,
        ),
    })
    .from(seq)
    .groupBy(seq.eventId);
}

/**
 * Different cards per festival and hour, crew chips left out. Needs no card
 * sequence, so it reads the transactions without one.
 */
function cardsPerHour(w: FestivalWindows) {
  const tx = transactions(w);
  return db
    .select({
      eventId: tx.eventId,
      hour: tx.hour,
      cards: sql<number>`count(distinct ${tx.cardId})`.mapWith(Number),
    })
    .from(tx)
    .where(sql`not ${tx.isCrew}`)
    .groupBy(tx.eventId, tx.hour);
}

/**
 * Every card transaction in the windows, with its festival, its money before
 * and after (balance plus Pfand at its value), whether the card is a crew
 * chip, and its hour.
 */
function transactions(w: FestivalWindows) {
  const ct = cardTransaction;
  const money = (balance: AnyColumn, deposit: AnyColumn) =>
    sql<number>`${balance} + ${deposit} * ${DEPOSIT_VALUE}`;
  return db
    .select({
      eventId: sql<string>`${w.eventId}`.as('event_id'),
      cardId: sql<string>`${ct.cardId}`.as('card_id'),
      type: sql<CardTransactionType>`${ct.transactionType}`.as('type'),
      orderId: sql<number | null>`${ct.orderId}`.as('order_id'),
      counter: sql<number | null>`${ct.counter}`.as('counter'),
      deviceTime: sql<Date>`${deviceLog.deviceTime}`.as('device_time'),
      hour: hourOf(deviceLog.deviceTime).as('hour'),
      before: money(ct.balanceBefore, ct.depositBefore).as('before'),
      after: money(ct.balanceAfter, ct.depositAfter).as('after'),
      isCrew: sql<boolean>`${ct.cardId} in ${crewChipCardIds}`.as('is_crew'),
    })
    .from(ct)
    .innerJoin(deviceLog, eq(deviceLog.clientId, ct.clientId))
    .innerJoin(w.relation, w.contains(deviceLog.deviceTime))
    .as('base');
}

/**
 * `transactions` with where each stands in its card's sequence within the
 * festival (by counter): position from the start and from the end.
 */
function sequencedTransactions(w: FestivalWindows) {
  const cardOrder = (dir: 'asc' | 'desc') =>
    sql.raw(`order by counter ${dir} nulls last, device_time ${dir}`);
  // Window functions read the inner select's aliases, so they're computed in
  // an outer select over it.
  const base = transactions(w);
  const card = sql`partition by ${base.eventId}, ${base.cardId}`;
  return db.$with('seq').as(
    db
      .select({
        eventId: base.eventId,
        cardId: base.cardId,
        type: base.type,
        orderId: base.orderId,
        before: base.before,
        after: base.after,
        isCrew: base.isCrew,
        position:
          sql<number>`row_number() over (${card} ${cardOrder('asc')})`.as(
            'position',
          ),
        positionFromEnd:
          sql<number>`row_number() over (${card} ${cardOrder('desc')})`.as(
            'position_from_end',
          ),
      })
      .from(base),
  );
}

type BudeSales = Awaited<ReturnType<typeof budeSales>>;

export const Route = createFileRoute('/crew/contactless/')({
  validateSearch: validateSalesSearch,
  component: ContactlessDashboard,
  head: () => seo({title: 'Contactless'}),
});

function ContactlessDashboard() {
  const salesFilter = useSalesFilter();
  const {events, selected, filter} = salesFilter;

  const {data} = useQuery({
    queryKey: ['contactlessStats', filter],
    queryFn: () => getContactlessStats({data: filter!}),
    enabled: filter != null,
    // Keep the stats up while a new filter loads instead of flashing a spinner.
    placeholderData: keepPreviousData,
  });
  const stats = useMemo(
    () => new Map(data?.perEvent.map((s) => [s.eventId, s])),
    [data],
  );
  const pending = useMemo(
    () => (filter && data ? pendingEventIds(filter, data.filter) : undefined),
    [filter, data],
  );

  return (
    <Container maxW="2xl" py="6">
      <Stack gap="8">
        <Stack gap="4">
          <Heading size="2xl">Contactless</Heading>
          {events?.length === 0 ? (
            <Text color="fg.muted">Keine Veranstaltungen</Text>
          ) : !events || !filter ? (
            <Loading />
          ) : (
            <SalesFilterBar {...salesFilter} events={events} />
          )}
        </Stack>
        {/* One query, so the sections show at once rather than pushing each
            other down as they load. */}
        {filter && !data && <Loading />}
        {filter && data && (
          <>
            <CardsPerHour
              rows={data.hourly}
              totals={stats}
              events={selected}
              filter={filter}
            />
            <Stack gap="3">
              <SectionHeading
                title="Geldfluss"
                getRows={() => moneyFlowExport(stats, selected)}
              />
              <MoneyFlowTable
                flows={stats}
                events={selected}
                pending={pending}
              />
            </Stack>
            <BudenSection
              rows={data.buden}
              filter={filter}
              events={selected}
              pending={pending}
            />
          </>
        )}
      </Stack>
    </Container>
  );
}

/**
 * What each Bude took in. Its own component so ticking a Bude only re-renders
 * this section, not the chart and money table above.
 */
function BudenSection({
  rows,
  filter,
  events,
  pending,
}: {
  rows: BudeSales;
  /** Passed on to a Bude's statistics, so it opens on the same festivals. */
  filter: SalesFilter;
  events: SalesEvent[];
  pending?: ReadonlySet<string>;
}) {
  // Buden unticked in the table, left out of its sum.
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());

  return (
    <Stack gap="3">
      <SectionHeading
        title="Buden"
        getRows={() =>
          salesTableExport(rows, 'Bude', events, excluded, 'revenue')
        }
      />
      {!rows.length ? (
        <Text color="fg.muted">Keine Verkäufe</Text>
      ) : (
        <SalesTable
          rows={rows}
          itemLabel="Bude"
          events={events}
          excluded={excluded}
          onExcludedChange={setExcluded}
          pending={pending}
          measure="revenue"
          renderLabel={(item) =>
            // Items without a bude (it was deleted) have no statistics.
            item.key ? (
              <Link asChild>
                <RouterLink
                  to="/crew/contactless/lists/$listId/stats"
                  params={{listId: item.key}}
                  search={salesSearch(filter)}
                >
                  {item.label}
                </RouterLink>
              </Link>
            ) : (
              item.label
            )
          }
        />
      )}
    </Stack>
  );
}
