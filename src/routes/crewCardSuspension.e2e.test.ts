import {beforeAll, describe, expect, inject, test} from 'vitest';
import {query} from '../../test/e2e/client';

// `suspendLostCards` and `cardWithHolderCards` against the e2e database,
// called directly (their Slack flow is covered by crewCardLost.test.ts). The
// cards have no Wallet registrations, so nothing is pushed.
process.env.DB_DRIVER = 'pg';
process.env.TEST_DATABASE_URL = inject('e2e').dbUrl;
const {cardWithHolderCards, suspendLostCards} =
  await import('../server/crewCards.server');

const VALID_UNTIL = '2099-07-27 04:00+00';

type Card = {
  id: string;
  suspendedReason: string | null;
};

async function seedHolder(nickname: string, serials: [string, string]) {
  const [{id: holderId}] = await query<{id: string}>(
    `insert into "CrewCardHolder"(nickname, "pageToken") values ($1, $2)
     returning id`,
    [nickname, `page-${nickname}`],
  );
  const cards = await query<{id: string}>(
    `insert into "CrewCard"(serial, "holderId", "validUntil", "enrolledAt", "cardType", "walletAuthToken")
     values (decode($2, 'hex'), $1, $4, now(), 'APPLE_WALLET', 'suspend-token-suspend-token'),
            (decode($3, 'hex'), $1, $4, now(), 'PHYSICAL', null)
     returning id`,
    [holderId, serials[0], serials[1], VALID_UNTIL],
  );
  return {holderId, wallet: cards[0].id, chip: cards[1].id};
}

const cardsOf = (holderId: string) =>
  query<Card>(
    `select id, "suspendedReason" from "CrewCard" where "holderId" = $1
     order by "cardType" = 'PHYSICAL'`,
    [holderId],
  );
const pageToken = async (holderId: string) =>
  (
    await query<{pageToken: string}>(
      `select "pageToken" from "CrewCardHolder" where id = $1`,
      [holderId],
    )
  )[0].pageToken;

describe('suspending lost cards', () => {
  let one: Awaited<ReturnType<typeof seedHolder>>;
  let both: Awaited<ReturnType<typeof seedHolder>>;

  beforeAll(async () => {
    one = await seedHolder('Suspend One', ['A1E2E5000000A1', '53E2E5000000A2']);
    both = await seedHolder('Suspend Both', [
      'A1E2E5000000B1',
      '53E2E5000000B2',
    ]);
  });

  test("lists the holder's live cards", async () => {
    const card = await cardWithHolderCards(one.wallet);
    expect(card?.holder.viewer).toBeNull();
    expect(card?.holder.nickname).toBe('Suspend One');
    expect(card?.holder.crewCards.map(({id}) => id).sort()).toEqual(
      [one.wallet, one.chip].sort(),
    );
  });

  test('suspends only that card and rotates the page link', async () => {
    const before = await pageToken(one.holderId);
    const suspended = await suspendLostCards(one.wallet);
    expect(suspended.map(({id}) => id)).toEqual([one.wallet]);
    expect(await cardsOf(one.holderId)).toEqual([
      {id: one.wallet, suspendedReason: 'lost'},
      {id: one.chip, suspendedReason: null},
    ]);
    expect(await pageToken(one.holderId)).not.toBe(before);

    // No longer live: listed without it, and suspending again does nothing.
    const card = await cardWithHolderCards(one.wallet);
    expect(card?.holder.crewCards.map(({id}) => id)).toEqual([one.chip]);
    const token = await pageToken(one.holderId);
    expect(await suspendLostCards(one.wallet)).toEqual([]);
    expect(await pageToken(one.holderId)).toBe(token);
  });

  test("suspends all of the holder's cards", async () => {
    const suspended = await suspendLostCards(both.chip, {allOfHolder: true});
    expect(suspended.map(({id}) => id).sort()).toEqual(
      [both.wallet, both.chip].sort(),
    );
    expect(await cardsOf(both.holderId)).toEqual([
      {id: both.wallet, suspendedReason: 'lost'},
      {id: both.chip, suspendedReason: 'lost'},
    ]);
    // Others' cards are untouched.
    expect((await cardsOf(one.holderId))[1].suspendedReason).toBeNull();
  });

  test('an unknown card suspends nothing', async () => {
    expect(
      await suspendLostCards('00000000-0000-0000-0000-000000000000', {
        allOfHolder: true,
      }),
    ).toEqual([]);
  });
});
