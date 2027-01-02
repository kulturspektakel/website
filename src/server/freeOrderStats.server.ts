import {
  and,
  desc,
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
import {
  cardWindows,
  holderOrderIds,
  WALLET_CARD_ID_PREFIXES,
} from './crewCards.server';
import {
  crewCard,
  crewCardHolder,
  order,
  orderItem,
  productList,
  viewer,
} from './db/schema';
import {
  FREE_PAYMENTS,
  freeValue,
  hourOf,
  isFree,
  revenue,
  units,
  type FestivalWindows,
} from './salesWindows.server';
import type {CrewCardType} from '../utils/enums';

/** Whether a holder's cards of a type still work, see `crewCardUsage`. */
export type CrewCardStatus = 'active' | 'expired' | 'suspended';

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

/** Free payments as the page splits them: crew cards, bands, vouchers. */
export type FreeKind = (typeof FREE_PAYMENTS)[number];

/**
 * Per festival and kind of free payment: the free orders, their units and
 * their value at list price.
 */
export function freeByKind(w: FestivalWindows) {
  return db
    .select({
      eventId: w.eventId,
      kind: sql<FreeKind>`${order.payment}`,
      orders: sql<number>`count(distinct ${order.id})`.mapWith(Number),
      units,
      value:
        sql<number>`sum(${orderItem.amount} * ${orderItem.perUnitPrice})`.mapWith(
          Number,
        ),
    })
    .from(orderItem)
    .innerJoin(order, eq(order.id, orderItem.orderId))
    .innerJoin(w.relation, and(isFree, w.contains(order.createdAt)))
    .groupBy(w.eventId, order.payment);
}

/**
 * Per festival, the value at list price of everything given away and of
 * everything sold, to put the free part in proportion.
 */
export function valuePerEvent(w: FestivalWindows) {
  return db
    .select({eventId: w.eventId, free: freeValue, paid: revenue})
    .from(orderItem)
    .innerJoin(order, eq(order.id, orderItem.orderId))
    .innerJoin(w.relation, w.contains(order.createdAt))
    .groupBy(w.eventId);
}

/** Free orders per festival, hour (epoch ms of its start) and kind. */
export function freeOrdersPerHour(w: FestivalWindows) {
  const hour = hourOf(order.createdAt);
  return db
    .select({
      eventId: w.eventId,
      hour,
      kind: sql<FreeKind>`${order.payment}`,
      orders: sql<number>`count(*)`.mapWith(Number),
    })
    .from(order)
    .innerJoin(w.relation, and(isFree, w.contains(order.createdAt)))
    .groupBy(w.eventId, hour, order.payment);
}

/**
 * Per festival, who ordered with a crew card: the people (a chip and a
 * wallet pass of the same person are one) and the different cards (wallet
 * ones among them).
 */
export function crewCardsPerEvent(w: FestivalWindows) {
  const serial = order.crewCardSerial;
  const cw = cardWindows(db);
  return db
    .select({
      eventId: w.eventId,
      people: sql<number>`count(distinct ${cw.holderId})`.mapWith(Number),
      cards: sql<number>`count(distinct ${serial})`.mapWith(Number),
      walletCards:
        sql<number>`count(distinct ${serial}) filter (where get_byte(${serial}, 0) in (${WALLET_CARD_ID_PREFIXES.APPLE_WALLET}, ${WALLET_CARD_ID_PREFIXES.GOOGLE_WALLET}))`.mapWith(
          Number,
        ),
    })
    .from(order)
    .innerJoin(w.relation, crewOrders(w))
    .leftJoin(cw, cardWindowContains(cw))
    .groupBy(w.eventId);
}

/**
 * Every crew card holder, with their cards' types and, over all picked
 * festivals and all their cards (chip and wallet alike), their orders, units
 * and value at list price. An order belongs to the card whose window (see
 * `cardWindows`) contains it, so a re-assigned chip's orders stay with each
 * holder. `cards`: per card type they ever had, its status: `active` if
 * one of those cards is unsuspended and unexpired, else `expired` if one is
 * merely expired, else `suspended`; `liveCardId`, `liveValidUntil`: its unsuspended card. `slack`: a Slack user (with
 * their Slack `profilePicture`), not just a nickname. `privileged`: works at the
 * Bonbude. Most used first.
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

  const unsuspended = sql`${crewCard.suspendedAt} is null`;
  const active = sql`${unsuspended} and ${crewCard.validUntil} > now()`;
  // Per holder and card type, its best card's status.
  const statusOf = sql<CrewCardStatus>`case
    when bool_or(${active}) then 'active'
    when bool_or(${unsuspended}) then 'expired'
    else 'suspended'
  end`;
  const [holders, types] = await Promise.all([
    db
      .select({
        id: crewCardHolder.id,
        name: sql<string>`coalesce(${viewer.displayName}, ${crewCardHolder.nickname}::text, '')`,
        // A Slack user, rather than someone known only by a nickname.
        slack: sql<boolean>`${crewCardHolder.viewerId} is not null`,
        profilePicture: viewer.profilePicture,
        // Works at the Bonbude.
        privileged: crewCardHolder.privileged,
      })
      .from(crewCardHolder)
      .innerJoin(crewCard, eq(crewCard.holderId, crewCardHolder.id))
      .leftJoin(viewer, eq(viewer.id, crewCardHolder.viewerId))
      .groupBy(crewCardHolder.id, viewer.displayName, viewer.profilePicture),
    db
      .select({
        holderId: crewCard.holderId,
        type: crewCard.cardType,
        status: statusOf,
        // The type's unsuspended card (a holder has at most one), to suspend,
        // and until when it's valid.
        liveCardId: sql<
          string | null
        >`(array_agg(${crewCard.id}) filter (where ${unsuspended}))[1]`,
        liveValidUntil:
          sql<Date | null>`max(${crewCard.validUntil}) filter (where ${unsuspended})`.mapWith(
            crewCard.validUntil,
          ),
      })
      .from(crewCard)
      .groupBy(crewCard.holderId, crewCard.cardType),
  ]);
  const cards = new Map<
    string,
    {
      type: CrewCardType;
      status: CrewCardStatus;
      liveCardId: string | null;
      liveValidUntil: Date | null;
    }[]
  >();
  for (const {holderId, ...card} of types) {
    cards.set(holderId, [...(cards.get(holderId) ?? []), card]);
  }
  return holders
    .map((h) => ({
      ...h,
      cards: cards.get(h.id) ?? [],
      orders: usage.get(h.id)?.orders ?? 0,
      units: usage.get(h.id)?.units ?? 0,
      value: usage.get(h.id)?.value ?? 0,
    }))
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
}

/**
 * A holder's orders in the windows, newest first: those of all their cards
 * (see `holderOrderIds`), so the ones `crewCardUsage` counts. Each with its
 * festival, Bude and items at list price.
 */
export async function crewCardOrders(w: FestivalWindows, holderId: string) {
  const rows = await db
    .select({
      id: order.id,
      createdAt: order.createdAt,
      eventId: w.eventId,
      name: orderItem.name,
      amount: orderItem.amount,
      perUnitPrice: orderItem.perUnitPrice,
      bude: productList.name,
      emoji: productList.emoji,
    })
    .from(order)
    .innerJoin(w.relation, w.contains(order.createdAt))
    .innerJoin(orderItem, eq(orderItem.orderId, order.id))
    .leftJoin(productList, eq(productList.id, orderItem.productListId))
    .where(inArray(order.id, holderOrderIds(holderId)))
    .orderBy(desc(order.createdAt), orderItem.id);
  const orders = new Map<
    number,
    {
      id: number;
      createdAt: Date;
      eventId: string;
      bude: string | null;
      emoji: string | null;
      items: {name: string; amount: number; value: number}[];
    }
  >();
  for (const r of rows) {
    let o = orders.get(r.id);
    if (!o) {
      o = {
        id: r.id,
        createdAt: r.createdAt,
        eventId: r.eventId,
        bude: r.bude,
        emoji: r.emoji,
        items: [],
      };
      orders.set(r.id, o);
    }
    o.items.push({
      name: r.name,
      amount: r.amount,
      value: r.amount * r.perUnitPrice,
    });
  }
  return [...orders.values()];
}
