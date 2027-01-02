import {randomBytes} from 'crypto';
import * as Sentry from '@sentry/tanstackstart-react';
import {addDays, addYears, isAfter, subDays} from 'date-fns';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  or,
  sql,
  type SQLWrapper,
} from 'drizzle-orm';
import {db, type DbExecutor, type DbTransaction} from './db.server';
import {
  crewCard,
  crewCardEnrollment,
  crewCardHolder,
  event,
  order,
} from './db/schema';
import {
  grantBonbudePrivilege,
  isBonbudeMember,
} from './crewCardPrivileges.server';
import {
  CrewCardSuspendedReason,
  CrewCardType,
  EventType,
  isWalletCard,
  type WalletCardType,
} from '../utils/enums';
import {dateToKultEpoch, kultEpochToDate} from '../utils/cardUtils';
import {capToDevice, DEVICE_LIMITS} from '../utils/deviceLimits';
import {pushToCrewCardDevices} from './appleWallet/push.server';
import {voidCrewCardGoogleWallet} from './googleWallet/crewCard.server';

/**
 * Every chip id that is or was a CrewCard or an unassigned crew enrollment, in
 * `CardTransaction.cardId`'s format (uppercase hex), as a subquery: a crew
 * chip occasionally shows up as a KultCard too, and card statistics leave it
 * out with `${cardId} not in ${crewChipCardIds}`.
 */
export const crewChipCardIds = sql`(
  select upper(encode(${crewCard.serial}, 'hex')) from ${crewCard}
  union
  select upper(encode(${crewCardEnrollment.serial}, 'hex')) from ${crewCardEnrollment}
)`;

/**
 * CrewCards (docs/crew-card-holders-plan.md):
 *
 * - A `CrewCardHolder` is a person, a Slack user or a nickname. `privileged`
 *   (Bonbude) is theirs and applies to all their cards.
 * - A `CrewCard` is one issuance of a serial (a chip's NFC UID or a wallet
 *   card's `A1…`/`A2…` id) to a holder. Rows are never deleted. A holder has at most
 *   one live (unsuspended) card per type, a serial at most one live card.
 * - A `CrewCardEnrollment` is a physical chip enrolled on a device that nobody
 *   has been assigned yet. It works anonymously until `validUntil`.
 *
 * Orders carry only the serial. A card's order window runs from its
 * `enrolledAt` until the serial's next card or newer enrollment starts, so
 * suspending a card doesn't end it: orders paid with a card after it was
 * suspended still belong to it.
 */

type CrewCardHolderIdentity = {viewerId: string} | {nickname: string};

/** The random part of a holder page URL, `/crewcard/<pageToken>`. */
function newPageToken(): string {
  return randomBytes(18).toString('base64url');
}

/** The holder for a Slack user or nickname, created if there's none yet. */
async function findOrCreateHolder(
  tx: DbTransaction,
  identity: CrewCardHolderIdentity,
) {
  const where =
    'viewerId' in identity
      ? eq(crewCardHolder.viewerId, identity.viewerId)
      : eq(crewCardHolder.nickname, identity.nickname);
  const existing = await tx.query.crewCardHolder.findFirst({where});
  if (existing) {
    return existing;
  }
  const [created] = await tx
    .insert(crewCardHolder)
    .values({...identity, pageToken: newPageToken()})
    .onConflictDoNothing()
    .returning();
  return created ?? (await tx.query.crewCardHolder.findFirst({where}))!;
}

/**
 * Issuing a card, inside the caller's transaction: the holder's live card of
 * the same type is suspended (`replaced`), as is a live card someone else has
 * on the same serial (`reassigned`), the new card is inserted and the serial's
 * enrollment, if any, is used up. The other card type is left alone: a holder
 * can have a physical card and a wallet pass at once. Returns the suspended
 * wallet cards for `voidWalletPasses` after the commit.
 */
async function issue(
  tx: DbTransaction,
  values: {
    holderId: string;
    serial: Buffer;
    cardType: CrewCardType;
    validUntil: Date;
    enrolledAt: Date;
    walletAuthToken?: string;
  },
) {
  const now = new Date();
  const replaced = await tx
    .update(crewCard)
    .set({suspendedAt: now, suspendedReason: CrewCardSuspendedReason.replaced})
    .where(
      and(
        eq(crewCard.holderId, values.holderId),
        eq(crewCard.cardType, values.cardType),
        isNull(crewCard.suspendedAt),
      ),
    )
    .returning({id: crewCard.id, cardType: crewCard.cardType});
  const reassigned = await tx
    .update(crewCard)
    .set({
      suspendedAt: now,
      suspendedReason: CrewCardSuspendedReason.reassigned,
    })
    .where(
      and(eq(crewCard.serial, values.serial), isNull(crewCard.suspendedAt)),
    )
    .returning({id: crewCard.id, cardType: crewCard.cardType});
  const [card] = await tx
    .insert(crewCard)
    .values({...values, issuedAt: now})
    .returning({
      id: crewCard.id,
      serial: crewCard.serial,
      validUntil: crewCard.validUntil,
    });
  await tx
    .delete(crewCardEnrollment)
    .where(eq(crewCardEnrollment.serial, values.serial));
  return {
    card,
    replaced: replaced.length > 0,
    voided: [...replaced, ...reassigned].filter(({cardType}) =>
      isWalletCard(cardType),
    ),
  };
}

/**
 * After suspending wallet cards (once committed): Apple passes get a push to
 * their devices, so they fetch the pass, now voided (appleWalletWebService.ts);
 * Google objects are set inactive (if they were ever created). Never throws:
 * the suspension stands either way, and the terminals reject the card through
 * the suspended list. Failures go to Sentry.
 */
async function voidWalletPasses(cards: Array<{id: string; cardType: string}>) {
  for (const {id, cardType} of cards) {
    const voided =
      cardType === CrewCardType.APPLE_WALLET
        ? pushToCrewCardDevices(id)
        : cardType === CrewCardType.GOOGLE_WALLET
          ? voidCrewCardGoogleWallet(id)
          : undefined;
    await voided?.catch((e: unknown) => {
      console.error('[wallet] voiding pass failed', e);
      Sentry.captureException(e);
    });
  }
}

/**
 * A card with its holder (name) and the holder's live cards, this one
 * included if it's live: what the "Deaktivieren" modal offers.
 */
export async function cardWithHolderCards(cardId: string) {
  return db.query.crewCard.findFirst({
    where: eq(crewCard.id, cardId),
    columns: {id: true, suspendedAt: true},
    with: {
      holder: {
        columns: {nickname: true},
        with: {
          viewer: {columns: {displayName: true}},
          crewCards: {
            where: isNull(crewCard.suspendedAt),
            columns: {id: true, serial: true, cardType: true, validUntil: true},
            orderBy: crewCard.cardType,
          },
        },
      },
    },
  });
}

/**
 * Suspends a card as `lost` (the "Deaktivieren" button in #crewcards), or with
 * `allOfHolder` every live card of its holder, and rotates the holder's page
 * link, which was shared with the cards. Wallet cards' passes are voided on
 * the holder's devices. Returns the cards suspended (none if they weren't live
 * anymore).
 */
export async function suspendLostCards(
  cardId: string,
  {allOfHolder = false}: {allOfHolder?: boolean} = {},
) {
  const cards = await db.transaction(async (tx) => {
    const [target] = await tx
      .select({holderId: crewCard.holderId})
      .from(crewCard)
      .where(eq(crewCard.id, cardId));
    if (!target) {
      return [];
    }
    const suspended = await tx
      .update(crewCard)
      .set({
        suspendedAt: new Date(),
        suspendedReason: CrewCardSuspendedReason.lost,
      })
      .where(
        and(
          allOfHolder
            ? eq(crewCard.holderId, target.holderId)
            : eq(crewCard.id, cardId),
          isNull(crewCard.suspendedAt),
        ),
      )
      .returning({
        id: crewCard.id,
        serial: crewCard.serial,
        cardType: crewCard.cardType,
      });
    if (suspended.length > 0) {
      await tx
        .update(crewCardHolder)
        .set({pageToken: newPageToken()})
        .where(eq(crewCardHolder.id, target.holderId));
    }
    return suspended;
  });
  await voidWalletPasses(cards);
  return cards;
}

/**
 * No membership event fires when a card is issued, so a holder already in
 * #bonbude (new, or one whose privilege was reset by hand) gets the privilege
 * here. Pass the membership lookup started alongside the issuing.
 */
async function applyBonbudeMembership(
  viewerId: string,
  membership: Promise<boolean>,
) {
  if (await membership) {
    await grantBonbudePrivilege(viewerId);
  }
}

/**
 * Assigns a physical chip (in #crewcards) to a Slack user or nickname. The chip
 * is an enrollment nobody has been assigned yet, or has a live card: then it's
 * a reassignment (fixing a wrong assignment, or handing a renewed card to
 * someone else), and the new card's window starts where the old one's last
 * enrollment did. Right after an issuance all orders move over; after a
 * renewal the previous holder keeps what came before. Assigning the chip to
 * its current holder changes nothing.
 */
export async function assignPhysicalCard(
  serial: Buffer,
  identity: CrewCardHolderIdentity,
) {
  // Nickname holders have no Slack account to look up.
  const membership =
    'viewerId' in identity
      ? isBonbudeMember(identity.viewerId)
      : Promise.resolve(false);
  const result = await db.transaction(async (tx) => {
    const [holder, enrollment, liveCard] = await Promise.all([
      findOrCreateHolder(tx, identity),
      tx.query.crewCardEnrollment.findFirst({
        where: eq(crewCardEnrollment.serial, serial),
        columns: {validUntil: true, enrolledAt: true},
      }),
      tx.query.crewCard.findFirst({
        where: and(eq(crewCard.serial, serial), isNull(crewCard.suspendedAt)),
        columns: {
          id: true,
          holderId: true,
          validUntil: true,
          enrolledAt: true,
          reenrolledAt: true,
        },
      }),
    ]);
    if (!enrollment && liveCard?.holderId === holder.id) {
      return {
        cardId: liveCard.id,
        validUntil: liveCard.validUntil,
        replaced: false,
        voided: [],
      };
    }
    const source =
      enrollment ??
      (liveCard && {
        validUntil: liveCard.validUntil,
        enrolledAt: liveCard.reenrolledAt ?? liveCard.enrolledAt,
      });
    if (!source) {
      throw new Error('Crew card not found');
    }
    const {card, replaced, voided} = await issue(tx, {
      holderId: holder.id,
      serial,
      cardType: CrewCardType.PHYSICAL,
      ...source,
    });
    return {cardId: card.id, validUntil: source.validUntil, replaced, voided};
  });
  await voidWalletPasses(result.voided);
  if ('viewerId' in identity) {
    await applyBonbudeMembership(identity.viewerId, membership);
  }
  return {
    cardId: result.cardId,
    validUntil: result.validUntil,
    replaced: result.replaced,
  };
}

/**
 * The Slack user's wallet card of the type they picked in `/crewcard`: their
 * live, unexpired one if they have it (handed out again, nothing changes),
 * otherwise a new one, valid until the day after the next Kulturspektakel,
 * replacing an expired one. Their cards of other types are left alone.
 */
export async function walletCardFor(
  viewerId: string,
  cardType: WalletCardType,
  now: Date,
) {
  const existing = await db.query.crewCardHolder.findFirst({
    where: eq(crewCardHolder.viewerId, viewerId),
    columns: {pageToken: true},
    with: {
      crewCards: {
        where: and(
          eq(crewCard.cardType, cardType),
          isNull(crewCard.suspendedAt),
          gt(crewCard.validUntil, now),
        ),
        columns: {id: true, validUntil: true},
      },
    },
  });
  const live = existing?.crewCards[0];
  if (existing && live) {
    return {ok: true as const, pageToken: existing.pageToken, card: live};
  }

  const validity = walletCardValidity(await nextKulturspektakel(now), now);
  if (!validity.ok) {
    return validity;
  }
  const membership = isBonbudeMember(viewerId);
  const result = await db.transaction(async (tx) => {
    const holder = await findOrCreateHolder(tx, {viewerId});
    const {card, replaced, voided} = await issue(tx, {
      holderId: holder.id,
      serial: newWalletCardId(cardType),
      cardType,
      validUntil: validity.validUntil,
      enrolledAt: now,
      // Only the PassKit web service needs one.
      walletAuthToken:
        cardType === CrewCardType.APPLE_WALLET
          ? newWalletAuthToken()
          : undefined,
    });
    return {pageToken: holder.pageToken, card, issued: {replaced}, voided};
  });
  const {voided, ...issued} = result;
  await voidWalletPasses(voided);
  await applyBonbudeMembership(viewerId, membership);
  return {ok: true as const, ...issued};
}

/**
 * A device enrolled a physical chip. A chip with a live card is renewed: same
 * card, same holder, the new `validUntil`; `enrolledAt` stays, so the orders
 * before stay in the card's window. Any other chip becomes (or replaces) an
 * anonymous enrollment that waits for a holder.
 */
export async function recordEnrollment({
  serial,
  validUntil,
  enrolledAt,
  deviceId,
}: {
  serial: Buffer;
  validUntil: Date;
  enrolledAt: Date;
  deviceId: string;
}): Promise<{renewed: {holderId: string} | undefined}> {
  return db.transaction(async (tx) => {
    const [renewed] = await tx
      .update(crewCard)
      .set({validUntil, reenrolledAt: enrolledAt})
      .where(
        and(
          eq(crewCard.serial, serial),
          eq(crewCard.cardType, CrewCardType.PHYSICAL),
          isNull(crewCard.suspendedAt),
        ),
      )
      .returning({holderId: crewCard.holderId});
    if (!renewed) {
      const values = {validUntil, enrolledAt, deviceId};
      await tx
        .insert(crewCardEnrollment)
        .values({serial, ...values})
        .onConflictDoUpdate({target: crewCardEnrollment.serial, set: values});
    }
    return {renewed};
  });
}

/**
 * The card a card link (signed payload) is for: the serial's card with the
 * payload's `validUntil`, so an old link of a reused chip never leads to the
 * chip's next holder. The newest one if a reassignment copied it.
 */
export async function cardForPayload(serial: Buffer, validUntil: Date) {
  return db.query.crewCard.findFirst({
    where: and(
      eq(crewCard.serial, serial),
      eq(crewCard.validUntil, validUntil),
    ),
    orderBy: desc(crewCard.issuedAt),
    columns: {id: true, suspendedAt: true},
    with: {holder: {columns: {pageToken: true}}},
  });
}

/**
 * Cards with their order window: `[windowStart, windowEnd)`, where the end is
 * the start of the serial's next card or of a newer enrollment (null: open).
 * The window runs per serial, so the cards can be narrowed to the serials a
 * holder ever had; filter on the holder outside the subquery. `holderId` can
 * be a scalar subquery (see `queryHolder`).
 */
export function cardWindows(
  executor: DbExecutor,
  holderId?: string | SQLWrapper,
) {
  const nextCard = sql<Date | null>`lead(${crewCard.enrolledAt}) over (partition by ${crewCard.serial} order by ${crewCard.enrolledAt}, ${crewCard.issuedAt})`;
  return executor
    .select({
      cardId: sql<string>`${crewCard.id}`.as('cardId'),
      holderId: sql<string>`${crewCard.holderId}`.as('holderId'),
      serial: sql<Buffer>`${crewCard.serial}`.as('serial'),
      windowStart: sql<Date>`${crewCard.enrolledAt}`.as('windowStart'),
      windowEnd:
        sql<Date | null>`least(${nextCard}, ${crewCardEnrollment.enrolledAt})`.as(
          'windowEnd',
        ),
    })
    .from(crewCard)
    .leftJoin(
      crewCardEnrollment,
      and(
        eq(crewCardEnrollment.serial, crewCard.serial),
        gt(crewCardEnrollment.enrolledAt, crewCard.enrolledAt),
      ),
    )
    .where(
      holderId
        ? inArray(
            crewCard.serial,
            executor
              .select({serial: crewCard.serial})
              .from(crewCard)
              .where(eq(crewCard.holderId, holderId)),
          )
        : undefined,
    )
    .as('cardWindow');
}

/**
 * The ids of the orders paid with the holder's cards (all of them, old and
 * suspended ones too), as a subquery for `inArray(order.id, …)`.
 */
export function holderOrderIds(
  holderId: string | SQLWrapper,
  executor: DbExecutor = db,
) {
  const w = cardWindows(executor, holderId);
  return executor
    .select({id: order.id})
    .from(order)
    .innerJoin(
      w,
      and(
        eq(order.crewCardSerial, w.serial),
        gte(order.createdAt, w.windowStart),
        or(isNull(w.windowEnd), lt(order.createdAt, w.windowEnd)),
      ),
    )
    .where(eq(w.holderId, holderId));
}

/**
 * The ids of the orders paid with an enrolled chip nobody has been assigned
 * yet (since its enrollment), as a subquery for `inArray(order.id, …)`.
 */
export function enrollmentOrderIds(serial: Buffer, executor: DbExecutor = db) {
  return executor
    .select({id: order.id})
    .from(order)
    .innerJoin(
      crewCardEnrollment,
      and(
        eq(crewCardEnrollment.serial, order.crewCardSerial),
        gte(order.createdAt, crewCardEnrollment.enrolledAt),
      ),
    )
    .where(eq(crewCardEnrollment.serial, serial));
}

/**
 * The holder of the card whose window the order is in (none for an order not
 * paid with a CrewCard, or of a chip nobody is assigned), as a scalar
 * subquery, so the holder and their orders can be loaded in the same round
 * trip as the lookup (see `queryHolder`). The windows are computed over all
 * cards here, which is fine for a few hundred.
 */
export function orderHolderId(orderId: number, executor: DbExecutor = db) {
  const w = cardWindows(executor);
  return (
    executor
      .select({holderId: w.holderId})
      .from(order)
      .innerJoin(
        w,
        and(
          eq(w.serial, order.crewCardSerial),
          lte(w.windowStart, order.createdAt),
          or(isNull(w.windowEnd), gt(w.windowEnd, order.createdAt)),
        ),
      )
      .where(eq(order.id, orderId))
      // Windows of a serial don't overlap; this only keeps the subquery scalar.
      .limit(1)
  );
}

/**
 * The CrewCard lists for the devices (`/api/kultcash/lists`), as serials, in
 * one query (the endpoint is polled):
 *
 * - suspended: serials whose newest card is suspended as `lost` or `replaced`
 *   (a `reassigned` card has a live successor), that weren't enrolled again
 *   since (a re-enrolled chip waits for its next holder and must work) and
 *   that haven't expired.
 * - privileged: serials of live, unexpired cards whose holder is privileged.
 *
 * Expired cards are left out of both: the devices reject an expired payload on
 * their own, and a card's `validUntil` is the latest one its chip or pass
 * carries. A day of slack covers device clocks running behind.
 *
 * A device rejects the whole config if a list has more than
 * `crewCardListEntries` serials, so each is cut to that, keeping `lost` cards
 * first, then the most recently suspended (privileged: the newest cards).
 * `dropped` counts what was cut, for the caller to report.
 */
export async function deviceCardLists() {
  const unexpired = subDays(new Date(), 1);
  const newest = db
    .selectDistinctOn([crewCard.serial], {
      serial: crewCard.serial,
      validUntil: crewCard.validUntil,
      suspendedAt: crewCard.suspendedAt,
      suspendedReason: crewCard.suspendedReason,
    })
    .from(crewCard)
    .orderBy(crewCard.serial, desc(crewCard.issuedAt))
    .as('newest');

  const suspended = db
    .select({
      privileged: sql<boolean>`false`.as('privileged'),
      serial: newest.serial,
      lost: sql<boolean>`${newest.suspendedReason} = ${CrewCardSuspendedReason.lost}`.as(
        'lost',
      ),
      // When the card was suspended (privileged: issued), for the ranking.
      rankedAt: sql<Date>`${newest.suspendedAt}`.as('rankedAt'),
    })
    .from(newest)
    .leftJoin(
      crewCardEnrollment,
      and(
        eq(crewCardEnrollment.serial, newest.serial),
        gt(crewCardEnrollment.enrolledAt, newest.suspendedAt),
      ),
    )
    .where(
      and(
        inArray(newest.suspendedReason, [
          CrewCardSuspendedReason.lost,
          CrewCardSuspendedReason.replaced,
        ]),
        gt(newest.validUntil, unexpired),
        isNull(crewCardEnrollment.serial),
      ),
    );
  const privileged = db
    .select({
      privileged: sql<boolean>`true`.as('privileged'),
      serial: crewCard.serial,
      lost: sql<boolean>`false`.as('lost'),
      rankedAt: sql<Date>`${crewCard.issuedAt}`.as('rankedAt'),
    })
    .from(crewCard)
    .innerJoin(crewCardHolder, eq(crewCardHolder.id, crewCard.holderId))
    .where(
      and(
        isNull(crewCard.suspendedAt),
        gt(crewCard.validUntil, unexpired),
        eq(crewCardHolder.privileged, true),
      ),
    );
  // Most important first; `capToDevice` keeps the head of each list.
  const rows = await suspended
    .unionAll(privileged)
    .orderBy(sql`"lost" desc, "rankedAt" desc, "serial"`);

  const lists = {
    suspended: capToDevice(
      rows.filter((r) => !r.privileged).map((r) => r.serial),
      DEVICE_LIMITS.crewCardListEntries,
    ),
    privileged: capToDevice(
      rows.filter((r) => r.privileged).map((r) => r.serial),
      DEVICE_LIMITS.crewCardListEntries,
    ),
  };
  return {
    suspended: lists.suspended.kept,
    privileged: lists.privileged.kept,
    dropped: {
      suspended: lists.suspended.dropped,
      privileged: lists.privileged.dropped,
    },
  };
}

/**
 * Wallet card ids start with a byte per wallet, `A1` for Apple and `A2` for
 * Google, so they're recognisable at a glance (`A1:…`, `A2:…`) on a terminal
 * or in #crewcards, and the free-order stats count them. No physical card in
 * use starts with either (they start with 0x53).
 */
export const WALLET_CARD_ID_PREFIXES = {
  [CrewCardType.APPLE_WALLET]: 0xa1,
  [CrewCardType.GOOGLE_WALLET]: 0xa2,
} satisfies Record<WalletCardType, number>;

/** A 7-byte id (a physical card's NFC UID length): the prefix + 6 random. */
export function newWalletCardId(cardType: WalletCardType): Buffer {
  return Buffer.concat([
    Buffer.from([WALLET_CARD_ID_PREFIXES[cardType]]),
    randomBytes(6),
  ]);
}

/**
 * A wallet card's pass `authenticationToken`, which Wallet sends with every
 * web service request for the pass (Apple wants at least 16 characters).
 */
export function newWalletAuthToken(): string {
  return randomBytes(24).toString('base64url');
}

/**
 * The expiry of a CrewCard issued now that isn't tied to a device enrollment:
 * one day after the end of the next Kulturspektakel, snapped to the kult epoch
 * day boundary the card link stores. Refuses expiries more than a year ahead.
 */
export function walletCardValidity(
  nextEvent: {name: string; end: Date} | undefined,
  now: Date,
):
  | {ok: true; validUntilEpoch: number; validUntil: Date}
  | {ok: false; error: string} {
  if (!nextEvent) {
    return {
      ok: false,
      error: 'Es ist kein kommendes Kulturspektakel angelegt.',
    };
  }
  const validUntilEpoch = dateToKultEpoch(addDays(nextEvent.end, 1));
  const validUntil = kultEpochToDate(validUntilEpoch);
  if (isAfter(validUntil, addYears(now, 1))) {
    return {
      ok: false,
      error: `${nextEvent.name} ist mehr als ein Jahr entfernt.`,
    };
  }
  return {ok: true, validUntilEpoch, validUntil};
}

export async function nextKulturspektakel(
  now: Date,
  executor: DbExecutor = db,
) {
  return executor.query.event.findFirst({
    where: and(
      eq(event.eventType, EventType.Kulturspektakel),
      gt(event.end, now),
    ),
    orderBy: asc(event.start),
    columns: {id: true, name: true, start: true, end: true},
  });
}
