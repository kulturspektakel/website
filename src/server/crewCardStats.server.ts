import {
  and,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
} from 'drizzle-orm';
import {db} from './db.server';
import {cardWindows, WALLET_CARD_ID_PREFIX} from './crewCards.server';
import {crewCard, crewCardHolder, order, orderItem, viewer} from './db/schema';
import {hourOf, type FestivalWindows} from './salesWindows.server';
import type {CrewCardType} from '../utils/enums';

/**
 * Orders paid with a crew card (they carry its serial) that fall in one of
 * the windows' festivals.
 */
const crewOrders = (w: FestivalWindows) =>
  and(isNotNull(order.crewCardSerial), w.contains(order.createdAt));

/** An order is in a card's window (see `cardWindows`): it's that card's. */
const cardWindowContains = (cw: ReturnType<typeof cardWindows>) =>
  and(
    eq(order.crewCardSerial, cw.serial),
    gte(order.createdAt, cw.windowStart),
    or(isNull(cw.windowEnd), lt(order.createdAt, cw.windowEnd)),
  );

/**
 * Per festival, what the crew cards were used for: orders, their units and
 * value at list price, the people who ordered (a chip and a wallet pass of
 * the same person are one), the different cards (wallet ones among them),
 * and the orders marked as for someone else.
 */
export function crewCardsPerEvent(w: FestivalWindows) {
  const serial = order.crewCardSerial;
  const cw = cardWindows(db);
  return db
    .select({
      eventId: w.eventId,
      orders: sql<number>`count(distinct ${order.id})`.mapWith(Number),
      units: sql<number>`sum(${orderItem.amount})`.mapWith(Number),
      value:
        sql<number>`sum(${orderItem.amount} * ${orderItem.perUnitPrice})`.mapWith(
          Number,
        ),
      people: sql<number>`count(distinct ${cw.holderId})`.mapWith(Number),
      cards: sql<number>`count(distinct ${serial})`.mapWith(Number),
      walletCards:
        sql<number>`count(distinct ${serial}) filter (where get_byte(${serial}, 0) = ${WALLET_CARD_ID_PREFIX})`.mapWith(
          Number,
        ),
      notForMe:
        sql<number>`count(distinct ${order.id}) filter (where ${order.notForMe})`.mapWith(
          Number,
        ),
    })
    .from(orderItem)
    .innerJoin(order, eq(order.id, orderItem.orderId))
    .innerJoin(w.relation, crewOrders(w))
    .leftJoin(cw, cardWindowContains(cw))
    .groupBy(w.eventId);
}

/** Crew card orders per festival and hour (epoch ms of its start). */
export function crewCardOrdersPerHour(w: FestivalWindows) {
  const hour = hourOf(order.createdAt);
  return db
    .select({
      eventId: w.eventId,
      hour,
      orders: sql<number>`count(*)`.mapWith(Number),
    })
    .from(order)
    .innerJoin(w.relation, crewOrders(w))
    .groupBy(w.eventId, hour);
}

/**
 * Every person with a live crew card or one used in the windows, with their
 * cards' types and, over all picked festivals and all their cards (chip and
 * wallet alike), their orders, units and value at list price. An order
 * belongs to the card whose window (see `cardWindows`) contains it, so a
 * re-assigned chip's orders stay with each holder. `live`: whether they
 * still have an unsuspended card. `slack`: a Slack user (with their Slack
 * `profilePicture`), not just a nickname. Most used first.
 */
export async function crewCardUsage(w: FestivalWindows) {
  const cw = cardWindows(db);
  const used = await db
    .select({
      holderId: cw.holderId,
      orders: sql<number>`count(distinct ${order.id})`.mapWith(Number),
      units: sql<number>`sum(${orderItem.amount})`.mapWith(Number),
      value:
        sql<number>`sum(${orderItem.amount} * ${orderItem.perUnitPrice})`.mapWith(
          Number,
        ),
    })
    .from(order)
    .innerJoin(w.relation, crewOrders(w))
    .innerJoin(cw, cardWindowContains(cw))
    .innerJoin(orderItem, eq(orderItem.orderId, order.id))
    .groupBy(cw.holderId);
  const usage = new Map(used.map((u) => [u.holderId, u]));

  const live = sql`${crewCard.suspendedAt} is null`;
  const holders = await db
    .select({
      id: crewCardHolder.id,
      name: sql<string>`coalesce(${viewer.displayName}, ${crewCardHolder.nickname}::text, '')`,
      // A Slack user, rather than someone known only by a nickname.
      slack: sql<boolean>`${crewCardHolder.viewerId} is not null`,
      profilePicture: viewer.profilePicture,
      // Their live cards' types, or all of them if none is live. As text:
      // an array of an enum comes back as an unparsed string.
      cardTypes: sql<CrewCardType[]>`coalesce(
        array_agg(distinct ${crewCard.cardType}::text) filter (where ${live}),
        array_agg(distinct ${crewCard.cardType}::text)
      )`,
      live: sql<boolean>`bool_or(${live})`,
    })
    .from(crewCardHolder)
    .innerJoin(crewCard, eq(crewCard.holderId, crewCardHolder.id))
    .leftJoin(viewer, eq(viewer.id, crewCardHolder.viewerId))
    .groupBy(crewCardHolder.id, viewer.displayName, viewer.profilePicture)
    .having(
      or(
        sql`bool_or(${live})`,
        usage.size > 0
          ? inArray(crewCardHolder.id, [...usage.keys()])
          : undefined,
      ),
    );
  return holders
    .map((h) => ({
      ...h,
      orders: usage.get(h.id)?.orders ?? 0,
      units: usage.get(h.id)?.units ?? 0,
      value: usage.get(h.id)?.value ?? 0,
    }))
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
}
