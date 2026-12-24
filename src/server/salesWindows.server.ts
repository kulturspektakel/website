import {notFound} from '@tanstack/react-router';
import {inArray, notInArray, sql, type AnyColumn, type SQL} from 'drizzle-orm';
import {resolveWindow, type SalesFilter} from '../utils/salesFilter';
import {OrderPayment} from '../utils/enums';
import {db} from './db.server';
import {event, order, orderItem} from './db/schema';

/** Payments that make an order item free. */
export const FREE_PAYMENTS = [
  OrderPayment.FREE_CREW,
  OrderPayment.FREE_BAND,
  OrderPayment.VOUCHER,
];

export const isFree = inArray(order.payment, FREE_PAYMENTS);
const isPaid = notInArray(order.payment, FREE_PAYMENTS);

/** Order items' units summed. */
export const units = sql<number>`sum(${orderItem.amount})`.mapWith(Number);
/** How many of the units were free. */
export const freeUnits =
  sql<number>`coalesce(sum(${orderItem.amount}) filter (where ${isFree}), 0)`.mapWith(
    Number,
  );
/** What the paid order items brought in, in cents; free ones bring nothing. */
export const revenue =
  sql<number>`coalesce(sum(${orderItem.amount} * ${orderItem.perUnitPrice}) filter (where ${isPaid}), 0)`.mapWith(
    Number,
  );
/**
 * What the free order items would have cost, in cents: free orders keep each
 * item's list price.
 */
export const freeValue =
  sql<number>`coalesce(sum(${orderItem.amount} * ${orderItem.perUnitPrice}) filter (where ${isFree}), 0)`.mapWith(
    Number,
  );
/** How many paid orders the items are from. */
export const paidOrders =
  sql<number>`count(distinct ${order.id}) filter (where ${isPaid})`.mapWith(
    Number,
  );

/**
 * The hour a timestamp falls in, as epoch ms of its start. Truncating in UTC
 * is the festival-local hour too: Berlin is a whole number of hours off UTC.
 */
export const hourOf = (at: AnyColumn | SQL) =>
  sql<number>`extract(epoch from date_trunc('hour', ${at}))::bigint * 1000`.mapWith(
    Number,
  );

export type FestivalWindows = NonNullable<
  Awaited<ReturnType<typeof festivalWindows>>
>;

/**
 * The filter's window of each picked festival as a relation
 * `w(event_id, starts, ends)` to join against, so each order (or other row
 * with a timestamp) lands in the festival it happened during: orders aren't
 * linked to events, and like in `cardUtils.server.ts` an order belongs to the
 * festival it falls in. Null if the filter lies outside every festival. Throws notFound for unknown ids.
 */
export async function festivalWindows(filter: SalesFilter) {
  const festivals = await db
    .select({id: event.id, start: event.start, end: event.end})
    .from(event)
    .where(inArray(event.id, filter.eventIds));
  if (festivals.length !== new Set(filter.eventIds).size) {
    throw notFound();
  }
  const windows = festivals.flatMap((f) => {
    const w = resolveWindow(f, filter);
    return w ? [{eventId: f.id, ...w}] : [];
  });
  if (windows.length === 0) return null;

  return {
    relation: sql`(values ${sql.join(
      windows.map(
        (w) =>
          sql`(${w.eventId}, ${w.from.toISOString()}::timestamptz, ${w.to.toISOString()}::timestamptz)`,
      ),
      sql`, `,
    )}) as w(event_id, starts, ends)`,
    /** Join condition: `at` falls in the festival's window. */
    contains: (at: AnyColumn) => sql`${at} >= w.starts and ${at} < w.ends`,
    eventId: sql<string>`w.event_id`,
  };
}
