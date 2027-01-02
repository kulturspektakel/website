import {eq} from 'drizzle-orm';
import {db} from '../../server/db.server';
import {order as orderTable} from '../../server/db/schema';
import {awardedBadges, queryHolder} from '../../server/cardUtils.server';
import {badgeConfig, type BadgeKey} from '../../utils/badgeConfig';
import {getCurrentEvent} from '../../server/getCurrentEvent.server';
import {slackApiRequest} from '../../server/slack.server';
import {refreshHolderWalletPasses} from '../../server/crewCardPass.server';
import {formatCents} from '../../utils/currency';

export type CrewCardOrderPayload = {orderId: number};

/**
 * Triggered from `kultcash.ts` whenever a CrewCard order lands. Finds the card
 * the order belongs to (by its serial and time) and its holder, recomputes the
 * holder's badges (over all their cards) with the new order included, diffs
 * against the pre-order badges, and DMs them on Slack for each newly-awarded
 * one. The holder's live wallet pass gets the new totals and the order (with
 * any new badges) as its message, which Wallet shows as a notification, also
 * when the order was paid with their physical card.
 *
 * Orders of a chip nobody has been assigned yet have no holder: nothing to do.
 * They count once the chip is assigned.
 */
export async function handleCrewCardOrder({
  orderId,
}: CrewCardOrderPayload): Promise<void> {
  const [order, event] = await Promise.all([
    db.query.order.findFirst({
      where: eq(orderTable.id, orderId),
      columns: {crewCardSerial: true},
      with: {
        orderItems: {
          columns: {amount: true, perUnitPrice: true},
          with: {productList: {columns: {name: true}}},
        },
      },
    }),
    getCurrentEvent(),
  ]);
  if (!order?.crewCardSerial) {
    return;
  }
  // Finds the card's holder by the order itself, in the same round trip.
  const holder = await queryHolder({orderId}, event);
  if (!holder) {
    return;
  }

  const oldBadges = awardedBadges(
    holder.orders.filter((o) => o.id !== orderId),
    event,
  );
  const newBadges = awardedBadges(holder.orders, event);

  const newlyAwarded = newBadges.filter((nb) =>
    oldBadges.every((ob) => ob.badgeKey !== nb.badgeKey),
  );

  // Viewer ids are Slack ids; nickname holders have no Slack to DM.
  const viewerSlackId = holder.viewerId;
  await Promise.all([
    // Never throws, so a failed DM doesn't fail it; and if the DMs fail the
    // task and it's retried, the same message doesn't change the pass, so it
    // isn't pushed again.
    refreshHolderWalletPasses([holder.id], {
      message: orderMessage(
        order,
        newlyAwarded.map(({badgeKey}) => badgeKey),
      ),
    }),
    ...(viewerSlackId
      ? newlyAwarded.map((badge) =>
          slackApiRequest('chat.postMessage', {
            channel: viewerSlackId,
            text: `🎖️ Gratulation, du hast den ${badgeConfig[badge.badgeKey].name} Badge erhalten! Scanne deine CrewCard mit deinem Handy um deinen Badge zu sehen.`,
          }),
        )
      : []),
  ]);
}

/**
 * The pass message for an order, e.g. "3,50€ (Ausschank), neuer Badge: Early
 * Bird" (or ", 2 neue Badges"). Wallet only notifies when the value changes,
 * so the same order twice in a row notifies once.
 */
export function orderMessage(
  order: {
    orderItems: Array<{
      amount: number;
      perUnitPrice: number;
      productList: {name: string} | null;
    }>;
  },
  newBadges: BadgeKey[],
): string {
  const total = order.orderItems.reduce(
    (sum, item) => sum + item.amount * item.perUnitPrice,
    0,
  );
  const list = order.orderItems[0]?.productList?.name;
  // "3,50€": without the (no-break) space Intl puts before the €.
  let message = `${formatCents(total).replace(/\s/g, '')}${list ? ` (${list})` : ''}`;
  if (newBadges.length === 1) {
    message += `, neuer Badge: ${badgeConfig[newBadges[0]].name}`;
  } else if (newBadges.length > 1) {
    message += `, ${newBadges.length} neue Badges`;
  }
  return message;
}
