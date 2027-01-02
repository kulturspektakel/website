// The app's tables (Postgres schema `public`) — the source of truth for the
// database. To change it: edit this file, `yarn db:generate` for a migration in
// drizzle/, review the SQL, then `yarn db:migrate` (local .env is production).
// Functions and triggers live in hand-written SQL in the migrations.
//
// Started as `drizzle-kit pull` from production (2026-10-18), with these
// edits: timestamps read as `Date` (`mode: 'date'`); citext and bytea as custom
// types; default index opclasses (pull emitted wrong ones).
//
// Timestamps are `timestamptz` (defaults at millisecond precision, like a JS
// `Date`), and generated ids (`gen_random_uuid()`) and
// `Viewer.updatedAt` (trigger) are filled in by the database, so writers
// outside the app (Directus, SQL) get them too. Ids are opaque text: older
// rows have Prisma cuids.
import {
  customType,
  pgTable,
  uniqueIndex,
  integer,
  serial,
  timestamp,
  index,
  text,
  uuid,
  doublePrecision,
  jsonb,
  foreignKey,
  boolean,
  varchar,
  smallint,
  primaryKey,
  pgEnum,
  check,
  real,
} from 'drizzle-orm/pg-core';
import {sql, type SQL} from 'drizzle-orm';
import * as enums from '../../utils/enums';

// Case-insensitive text (the `citext` extension), read and written as string.
const citext = customType<{data: string}>({dataType: () => 'citext'});

// Binary data. node-postgres returns a Buffer (a Uint8Array, like Prisma's
// `Bytes`).
const bytea = customType<{data: Buffer; driverData: Buffer}>({
  dataType: () => 'bytea',
});

export const bandRepertoire = pgEnum('BandRepertoire', enums.BandRepertoire);
export const bookingContactRole = pgEnum(
  'BookingContactRole',
  enums.BookingContactRole,
);
export const cardTransactionType = pgEnum(
  'CardTransactionType',
  enums.CardTransactionType,
);
export const crewCardType = pgEnum('CrewCardType', enums.CrewCardType);
export const crewCardSuspendedReason = pgEnum(
  'CrewCardSuspendedReason',
  enums.CrewCardSuspendedReason,
);
export const demoEmbedType = pgEnum('DemoEmbedType', enums.DemoEmbedType);
export const deviceType = pgEnum('DeviceType', enums.DeviceType);
export const dietType = pgEnum('DietType', enums.DietType);
export const donationSource = pgEnum('DonationSource', enums.DonationSource);
export const eventType = pgEnum('EventType', enums.EventType);
export const genreCategory = pgEnum('GenreCategory', enums.GenreCategory);
export const heardAboutBookingFrom = pgEnum(
  'HeardAboutBookingFrom',
  enums.HeardAboutBookingFrom,
);
export const minimumAge = pgEnum('MinimumAge', enums.MinimumAge);
export const noiseTagType = pgEnum('NoiseTagType', enums.NoiseTagType);
export const nonceRequestStatus = pgEnum(
  'NonceRequestStatus',
  enums.NonceRequestStatus,
);
export const orderPayment = pgEnum('OrderPayment', enums.OrderPayment);
export const previouslyPlayed = pgEnum(
  'PreviouslyPlayed',
  enums.PreviouslyPlayed,
);

export const deviceConfigVersion = pgTable(
  'DeviceConfigVersion',
  {
    crc32: integer().notNull(),
    version: serial().primaryKey().notNull(),
    createdAt: timestamp({withTimezone: true, mode: 'date'})
      .default(sql`CURRENT_TIMESTAMP(3)`)
      .notNull(),
  },
  (table) => [
    uniqueIndex('DeviceConfigVersion_crc32_key').using('btree', table.crc32),
  ],
);

export const donation = pgTable(
  'Donation',
  {
    amount: integer().notNull(),
    createdAt: timestamp({withTimezone: true, mode: 'date'})
      .default(sql`CURRENT_TIMESTAMP(3)`)
      .notNull(),
    email: text(),
    name: text(),
    reference: text(),
    source: donationSource().notNull(),
    message: text(),
    sentConfirmationAt: timestamp({withTimezone: true, mode: 'date'}),
    id: uuid().defaultRandom().primaryKey().notNull(),
    spendenQuittungAt: timestamp({withTimezone: true, mode: 'date'}),
    quittungCity: text(),
    quittungName: text(),
    quittungStreet: text(),
    amountPins: integer(),
  },
  (table) => [index('Donation_reference_idx').using('btree', table.reference)],
);

export const gmailReminders = pgTable('GmailReminders', {
  messageId: text().primaryKey().notNull(),
  account: text().notNull(),
});

export const itemLocation = pgTable('ItemLocation', {
  timeStamp: timestamp({withTimezone: true, mode: 'date'})
    .primaryKey()
    .notNull(),
  latitude: doublePrecision().notNull(),
  longitude: doublePrecision().notNull(),
  payload: jsonb().notNull(),
});

export const page = pgTable('Page', {
  slug: text().primaryKey().notNull(),
  content: text(),
  left: text(),
  right: text(),
  bottom: text(),
  title: text().notNull(),
});

export const shortDomainRedirect = pgTable('ShortDomainRedirect', {
  slug: text().primaryKey().notNull(),
  targetUrl: text().notNull(),
});

export const twoFactor = pgTable(
  'TwoFactor',
  {
    account: text().notNull(),
    service: text().notNull(),
    secret: text().notNull(),
  },
  (table) => [
    uniqueIndex('TwoFactor_account_service_key').using(
      'btree',
      table.account,
      table.service,
    ),
  ],
);

export const news = pgTable('News', {
  slug: text().primaryKey().notNull(),
  title: text().notNull(),
  content: text().notNull(),
  createdAt: timestamp({withTimezone: true, mode: 'date'})
    .default(sql`CURRENT_TIMESTAMP(3)`)
    .notNull(),
});

export const event = pgTable('Event', {
  id: text().primaryKey().notNull(),
  name: text().notNull(),
  start: timestamp({withTimezone: true, mode: 'date'}).notNull(),
  end: timestamp({withTimezone: true, mode: 'date'}).notNull(),
  eventType: eventType().notNull(),
  bandApplicationStart: timestamp({withTimezone: true, mode: 'date'}),
  bandApplicationEnd: timestamp({withTimezone: true, mode: 'date'}),
  djApplicationEnd: timestamp({withTimezone: true, mode: 'date'}),
  poster: uuid(),
  description: text(),
  djApplicationStart: timestamp({withTimezone: true, mode: 'date'}),
  latitude: doublePrecision(),
  location: text(),
  longitude: doublePrecision(),
  lineupAnnouncementTime: timestamp({withTimezone: true, mode: 'date'}),
  immichAlbumShareUrl: text(),
});

export const area = pgTable('Area', {
  id: text().primaryKey().notNull(),
  displayName: text().notNull(),
  order: integer().notNull(),
  themeColor: text().notNull(),
  latitude: doublePrecision().notNull(),
  longitude: doublePrecision().notNull(),
});

export const areaOpeningHour = pgTable(
  'AreaOpeningHour',
  {
    id: serial().primaryKey().notNull(),
    startTime: timestamp({withTimezone: true, mode: 'date'}).notNull(),
    endTime: timestamp({withTimezone: true, mode: 'date'}).notNull(),
    areaId: text().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.areaId],
      foreignColumns: [area.id],
      name: 'AreaOpeningHour_areaId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
  ],
);

export const bandApplication = pgTable(
  'BandApplication',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    createdAt: timestamp({withTimezone: true, mode: 'date'})
      .default(sql`CURRENT_TIMESTAMP(3)`)
      .notNull(),
    email: text().notNull(),
    bandname: text().notNull(),
    genre: text(),
    city: text().notNull(),
    facebook: text(),
    demo: text(),
    description: text(),
    numberOfArtists: integer(),
    numberOfNonMaleArtists: integer(),
    contactName: text().notNull(),
    contactPhone: text().notNull(),
    // Null for applications from before the form asked.
    contactRole: bookingContactRole(),
    knowsKultFrom: text(),
    distance: doublePrecision(),
    // Why a band from far away thinks the trip works (the booking form asks
    // from 300 km on). Null when not asked, and for older applications.
    distanceReason: text(),
    facebookLikes: integer(),
    website: text(),
    genreCategory: genreCategory().notNull(),
    heardAboutBookingFrom: heardAboutBookingFrom(),
    contactedByViewerId: text(),
    instagram: text(),
    instagramFollower: integer(),
    eventId: text().notNull(),
    hasPreviouslyPlayed: previouslyPlayed(),
    lastContactedAt: timestamp({withTimezone: true, mode: 'date'}),
    latitude: doublePrecision(),
    longitude: doublePrecision(),
    demoEmbedUrl: text(),
    demoEmbed: text(),
    demoEmbedType: demoEmbedType(),
    repertoire: bandRepertoire(),
    spotifyArtist: text(),
    spotifyMonthlyListeners: integer(),
    imageUrl: text(),
    stageColumn: integer(),
    stageRow: integer(),
    // `normalize_band_name` (migrations 0014, 0015): what a band is matched by
    // across events, since it has no stable id. Accents, apostrophes,
    // punctuation, spaces and the connecting words and/und/n are dropped.
    // Maintained by Postgres, so rows edited in Directus stay correct.
    normalizedName: text().generatedAlwaysAs(
      (): SQL => sql`normalize_band_name(${bandApplication.bandname})`,
    ),
  },
  (table) => [
    index('BandApplication_normalizedName_idx').using(
      'btree',
      table.normalizedName,
    ),
    foreignKey({
      columns: [table.contactedByViewerId],
      foreignColumns: [viewer.id],
      name: 'BandApplication_contactedByViewerId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('set null'),
    // The booking pages and their live queries are all per festival.
    index('BandApplication_eventId_idx').using('btree', table.eventId),
    foreignKey({
      columns: [table.eventId],
      foreignColumns: [event.id],
      name: 'BandApplication_eventId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
  ],
);

export const bandApplicationComment = pgTable(
  'BandApplicationComment',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    createdAt: timestamp({withTimezone: true, mode: 'date'})
      .default(sql`CURRENT_TIMESTAMP(3)`)
      .notNull(),
    viewerId: text().notNull(),
    comment: text().notNull(),
    bandApplicationId: uuid().notNull(),
  },
  (table) => [
    index('BandApplicationComment_bandApplicationId_idx').using(
      'btree',
      table.bandApplicationId,
    ),
    foreignKey({
      columns: [table.bandApplicationId],
      foreignColumns: [bandApplication.id],
      name: 'BandApplicationComment_bandApplicationId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
    foreignKey({
      columns: [table.viewerId],
      foreignColumns: [viewer.id],
      name: 'BandApplicationComment_viewerId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
  ],
);

export const viewer = pgTable('Viewer', {
  // Slack-keyed Viewers set the id themselves (the Slack user id).
  id: text()
    .primaryKey()
    .notNull()
    .default(sql`gen_random_uuid()::text`),
  displayName: text().notNull(),
  email: text().notNull(),
  profilePicture: text(),
  slackToken: text(),
  slackScopes: text().array(),
  updatedAt: timestamp({withTimezone: true, mode: 'date'})
    .default(sql`CURRENT_TIMESTAMP(3)`)
    .notNull(),
});

export const bandApplicationTag = pgTable(
  'BandApplicationTag',
  {
    bandApplicationId: uuid().notNull(),
    tag: citext().notNull(),
    createdAt: timestamp({withTimezone: true, mode: 'date'})
      .default(sql`CURRENT_TIMESTAMP(3)`)
      .notNull(),
    createdByViewerId: text().notNull(),
  },
  (table) => [
    uniqueIndex('BandApplicationTag_bandApplicationId_tag_key').using(
      'btree',
      table.bandApplicationId,
      table.tag,
    ),
    foreignKey({
      columns: [table.bandApplicationId],
      foreignColumns: [bandApplication.id],
      name: 'BandApplicationTag_bandApplicationId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
    foreignKey({
      columns: [table.createdByViewerId],
      foreignColumns: [viewer.id],
      name: 'BandApplicationTag_createdByViewerId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
  ],
);

export const bandPlaying = pgTable(
  'BandPlaying',
  {
    name: text().notNull(),
    startTime: timestamp({withTimezone: true, mode: 'date'}).notNull(),
    endTime: timestamp({withTimezone: true, mode: 'date'}).notNull(),
    description: text(),
    shortDescription: text(),
    genre: text(),
    instagram: text(),
    spotify: text(),
    facebook: text(),
    website: text(),
    youtube: text(),
    soundcloud: text(),
    areaId: text().notNull(),
    eventId: text().notNull(),
    slug: text().notNull(),
    photo: uuid(),
    id: uuid().defaultRandom().primaryKey().notNull(),
    spotifyPreviewUrl: text(),
    // See `BandApplication.normalizedName`.
    normalizedName: text().generatedAlwaysAs(
      (): SQL => sql`normalize_band_name(${bandPlaying.name})`,
    ),
  },
  (table) => [
    index('BandPlaying_normalizedName_idx').using(
      'btree',
      table.normalizedName,
    ),
    uniqueIndex('BandPlaying_areaId_startTime_key').using(
      'btree',
      table.areaId,
      table.startTime,
    ),
    uniqueIndex('BandPlaying_eventId_slug_key').using(
      'btree',
      table.eventId,
      table.slug,
    ),
    foreignKey({
      columns: [table.areaId],
      foreignColumns: [area.id],
      name: 'BandPlaying_areaId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
    foreignKey({
      columns: [table.eventId],
      foreignColumns: [event.id],
      name: 'BandPlaying_eventId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
  ],
);

export const deviceLog = pgTable(
  'DeviceLog',
  {
    clientId: text().primaryKey().notNull(),
    batteryVoltage: integer(),
    usbVoltage: integer(),
    deviceId: text().notNull(),
    createdAt: timestamp({withTimezone: true, mode: 'date'})
      .default(sql`CURRENT_TIMESTAMP(3)`)
      .notNull(),
    deviceTime: timestamp({withTimezone: true, mode: 'date'}).notNull(),
  },
  (table) => [
    // Contactless stats filter uploads by festival window.
    index('DeviceLog_deviceTime_idx').using('btree', table.deviceTime),
    foreignKey({
      columns: [table.deviceId],
      foreignColumns: [device.id],
      name: 'DeviceLog_deviceId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
  ],
);

export const cardTransaction = pgTable(
  'CardTransaction',
  {
    clientId: text().primaryKey().notNull(),
    cardId: text().notNull(),
    depositBefore: integer().notNull(),
    depositAfter: integer().notNull(),
    balanceBefore: integer().notNull(),
    balanceAfter: integer().notNull(),
    transactionType: cardTransactionType().notNull(),
    counter: integer(),
    orderId: integer(),
  },
  (table) => [
    // A card's transactions, newest first (the public card page).
    index('CardTransaction_cardId_counter_idx').using(
      'btree',
      table.cardId,
      table.counter,
    ),
    foreignKey({
      columns: [table.clientId],
      foreignColumns: [deviceLog.clientId],
      name: 'CardTransaction_clientId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
    foreignKey({
      columns: [table.orderId],
      foreignColumns: [order.id],
      name: 'CardTransaction_orderId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('set null'),
  ],
);

export const order = pgTable(
  'Order',
  {
    id: serial().primaryKey().notNull(),
    createdAt: timestamp({withTimezone: true, mode: 'date'})
      .default(sql`CURRENT_TIMESTAMP(3)`)
      .notNull(),
    payment: orderPayment().notNull(),
    deposit: integer().default(0).notNull(),
    deviceId: text(),
    // The `CrewCard.serial` the order was paid with. No foreign key: serials
    // of physical chips are reused, the card is the one whose order window
    // (`src/server/crewCards.server.ts`) contains `createdAt`.
    crewCardSerial: bytea(),
    notForMe: boolean(),
  },
  (table) => [
    index('Order_crewCardSerial_createdAt_idx').using(
      'btree',
      table.crewCardSerial,
      table.createdAt,
    ),
    // Sales stats filter orders by festival window, without a card serial.
    index('Order_createdAt_idx').using('btree', table.createdAt),
    foreignKey({
      columns: [table.deviceId],
      foreignColumns: [device.id],
      name: 'Order_deviceId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('set null'),
  ],
);

/** The changing content of a wallet CrewCard pass (`CrewCard.walletPass`). */
export type WalletPassFields = {
  /** The festival the pass is for; its bookings and badges are counted. */
  eventId: string;
  holderName: string;
  privileged: boolean;
  /** What the holder booked at that festival (all their cards), in cents. */
  bookingsTotal: number;
  /** Badges the holder was awarded at that festival. */
  badges: number;
  /** The latest message for the holder, or null. */
  message: string | null;
};

// A person CrewCards are issued to: a Slack user (`viewerId`) or someone
// without Slack (`nickname`). `privileged` (Bonbude, Slack users only)
// applies to all their cards. `pageToken` is the random, rotatable part of their holder page URL
// (`/crewcard/<pageToken>`).
export const crewCardHolder = pgTable(
  'CrewCardHolder',
  {
    id: uuid()
      .primaryKey()
      .notNull()
      .default(sql`gen_random_uuid()`),
    viewerId: text(),
    nickname: citext(),
    privileged: boolean().default(false).notNull(),
    pageToken: text().notNull(),
    createdAt: timestamp({withTimezone: true, mode: 'date'})
      .default(sql`CURRENT_TIMESTAMP(3)`)
      .notNull(),
  },
  (table) => [
    uniqueIndex('CrewCardHolder_viewerId_key').using('btree', table.viewerId),
    uniqueIndex('CrewCardHolder_nickname_key').using('btree', table.nickname),
    uniqueIndex('CrewCardHolder_pageToken_key').using('btree', table.pageToken),
    check(
      'CrewCardHolder_identity_check',
      sql`num_nonnulls(${table.viewerId}, ${table.nickname}) = 1`,
    ),
    // Bonbude follows #bonbude (crewCardPrivileges.server.ts), so only Slack
    // users can have it.
    check(
      'CrewCardHolder_privileged_check',
      sql`NOT ${table.privileged} OR ${table.viewerId} IS NOT NULL`,
    ),
    foreignKey({
      columns: [table.viewerId],
      foreignColumns: [viewer.id],
      name: 'CrewCardHolder_viewerId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
  ],
);

// One issuance of a card to a holder. Rows are never deleted, so they're the
// history of who had which card; a physical chip handed to someone else gets a
// new row. A holder has at most one live (unsuspended) card per type, a serial
// at most one live card. Orders belong to the card whose window contains them:
// from `enrolledAt` until the serial's next card (see crewCards.server.ts).
export const crewCard = pgTable(
  'CrewCard',
  {
    id: uuid()
      .primaryKey()
      .notNull()
      .default(sql`gen_random_uuid()`),
    // The 7-byte id the devices read: a physical chip's NFC UID or a wallet
    // card's random `A1…` (Apple, also its PassKit serial number) or `A2…`
    // (Google) id.
    serial: bytea().notNull(),
    cardType: crewCardType().notNull(),
    holderId: uuid().notNull(),
    validUntil: timestamp({withTimezone: true, mode: 'date'}).notNull(),
    // Start of the card's order window: the chip's enrollment (physical) or the
    // issuance (wallet).
    enrolledAt: timestamp({withTimezone: true, mode: 'date'}).notNull(),
    // Physical cards: the chip's last re-enrollment while this card was live
    // (which renews `validUntil` and keeps the holder).
    reenrolledAt: timestamp({withTimezone: true, mode: 'date'}),
    issuedAt: timestamp({withTimezone: true, mode: 'date'})
      .default(sql`CURRENT_TIMESTAMP(3)`)
      .notNull(),
    suspendedAt: timestamp({withTimezone: true, mode: 'date'}),
    suspendedReason: crewCardSuspendedReason(),
    // Apple Wallet cards: the pass's `authenticationToken` for the PassKit web
    // service (random, set when the card is created). Null for other cards.
    walletAuthToken: text(),
    // Wallet cards: when the pass content last changed, set by whoever pushes
    // the update. Null until the first one; the pass then dates from
    // `enrolledAt`.
    passUpdatedAt: timestamp({withTimezone: true, mode: 'date'}),
    // Wallet cards: what the pass shows, as last built and announced
    // (src/server/crewCardPass.server.ts). Passes are served from it, so they
    // only change when it's refreshed, which also bumps `passUpdatedAt` and
    // pushes. Null until the pass is first downloaded.
    walletPass: jsonb().$type<WalletPassFields>(),
  },
  (table) => [
    uniqueIndex('CrewCard_holderId_cardType_live_key')
      .using('btree', table.holderId, table.cardType)
      .where(sql`${table.suspendedAt} IS NULL`),
    uniqueIndex('CrewCard_serial_live_key')
      .using('btree', table.serial)
      .where(sql`${table.suspendedAt} IS NULL`),
    // The newest card of a serial (device lists, card links) and the order
    // windows, which run per serial.
    index('CrewCard_serial_issuedAt_idx').using(
      'btree',
      table.serial,
      table.issuedAt,
    ),
    // A holder's cards, including suspended ones (their orders).
    index('CrewCard_holderId_idx').using('btree', table.holderId),
    check(
      'CrewCard_suspended_check',
      sql`(${table.suspendedAt} IS NULL) = (${table.suspendedReason} IS NULL)`,
    ),
    // The devices match 7-byte UIDs only (src/utils/deviceLimits.ts).
    check('CrewCard_serial_check', sql`octet_length(${table.serial}) = 7`),
    check(
      'CrewCard_walletAuthToken_check',
      sql`${table.cardType} <> 'APPLE_WALLET' OR ${table.walletAuthToken} IS NOT NULL`,
    ),
    foreignKey({
      columns: [table.holderId],
      foreignColumns: [crewCardHolder.id],
      name: 'CrewCard_holderId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
  ],
);

// A physical chip enrolled on a device that has no holder yet. Not a card: it
// works anonymously (unprivileged) until `validUntil`, and becomes a CrewCard
// when it's assigned in #crewcards.
export const crewCardEnrollment = pgTable(
  'CrewCardEnrollment',
  {
    serial: bytea().primaryKey().notNull(),
    validUntil: timestamp({withTimezone: true, mode: 'date'}).notNull(),
    enrolledAt: timestamp({withTimezone: true, mode: 'date'}).notNull(),
    deviceId: text(),
  },
  (table) => [
    foreignKey({
      columns: [table.deviceId],
      foreignColumns: [device.id],
      name: 'CrewCardEnrollment_deviceId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('set null'),
  ],
);

// A wallet CrewCard pass installed on a device, registered through the PassKit
// web service (src/server/appleWalletWebService.ts). One pass can be on several
// devices (iCloud sync, a forwarded .pkpass). The push token belongs to the
// device, so it's repeated on each of its rows and updated on all of them.
export const walletPassRegistration = pgTable(
  'WalletPassRegistration',
  {
    deviceLibraryIdentifier: text().notNull(),
    crewCardId: uuid().notNull(),
    pushToken: text().notNull(),
    createdAt: timestamp({withTimezone: true, mode: 'date'})
      .default(sql`CURRENT_TIMESTAMP(3)`)
      .notNull(),
  },
  (table) => [
    index('WalletPassRegistration_crewCardId_idx').using(
      'btree',
      table.crewCardId,
    ),
    foreignKey({
      columns: [table.crewCardId],
      foreignColumns: [crewCard.id],
      name: 'WalletPassRegistration_crewCardId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    primaryKey({
      columns: [table.deviceLibraryIdentifier, table.crewCardId],
      name: 'WalletPassRegistration_pkey',
    }),
  ],
);

export const device = pgTable(
  'Device',
  {
    id: text().primaryKey().notNull(),
    lastSeen: timestamp({withTimezone: true, mode: 'date'}),
    productListId: integer(),
    softwareVersion: text(),
    type: deviceType().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.productListId],
      foreignColumns: [productList.id],
      name: 'Device_productListId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('set null'),
  ],
);

export const deviceLocation = pgTable(
  'DeviceLocation',
  {
    id: text().primaryKey().notNull(),
    deviceId: text().notNull(),
    createdAt: timestamp({withTimezone: true, mode: 'date'}).notNull(),
    latitude: doublePrecision(),
    longitude: doublePrecision(),
    locationName: text().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.deviceId],
      foreignColumns: [device.id],
      name: 'DeviceLocation_deviceId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
  ],
);

export const productList = pgTable(
  'ProductList',
  {
    // In production the sequence is `productlist_id_seq` (it predates
    // Prisma's naming); drizzle-kit doesn't compare sequence names, so
    // `serial()` matches. A fresh database gets `ProductList_id_seq`.
    id: serial().primaryKey().notNull(),
    name: varchar({length: 20}).notNull(),
    emoji: text(),
    active: boolean().default(true).notNull(),
    updatedAt: timestamp({withTimezone: true, mode: 'date'}),
    description: text(),
    lastUpdatedBy: text(),
  },
  (table) => [
    // The devices count the name in UTF-8 bytes (src/utils/deviceLimits.ts).
    check('ProductList_name_check', sql`octet_length(${table.name}) <= 20`),
    foreignKey({
      columns: [table.lastUpdatedBy],
      foreignColumns: [viewer.id],
      name: 'ProductList_lastUpdatedBy_fkey',
    })
      .onUpdate('cascade')
      .onDelete('set null'),
  ],
);

export const noiseLocationAssignment = pgTable(
  'NoiseLocationAssignment',
  {
    id: text()
      .primaryKey()
      .notNull()
      .default(sql`gen_random_uuid()::text`),
    locationId: text().notNull(),
    deviceId: text().notNull(),
    start: timestamp({withTimezone: true, mode: 'date'}),
    end: timestamp({withTimezone: true, mode: 'date'}),
  },
  (table) => [
    index('NoiseLocationAssignment_deviceId_start_idx').using(
      'btree',
      table.deviceId,
      table.start,
    ),
    index('NoiseLocationAssignment_locationId_start_idx').using(
      'btree',
      table.locationId,
      table.start,
    ),
    foreignKey({
      columns: [table.deviceId],
      foreignColumns: [device.id],
      name: 'NoiseLocationAssignment_deviceId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
    foreignKey({
      columns: [table.locationId],
      foreignColumns: [noiseLocation.id],
      name: 'NoiseLocationAssignment_locationId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
  ],
);

export const noiseLocation = pgTable(
  'NoiseLocation',
  {
    id: text()
      .primaryKey()
      .notNull()
      .default(sql`gen_random_uuid()::text`),
    projectId: text().notNull(),
    latitude: doublePrecision().notNull(),
    longitude: doublePrecision().notNull(),
    locationName: text().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.projectId],
      foreignColumns: [noiseProject.id],
      name: 'NoiseLocation_projectId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
  ],
);

export const noiseLocationLimit = pgTable(
  'NoiseLocationLimit',
  {
    id: text()
      .primaryKey()
      .notNull()
      .default(sql`gen_random_uuid()::text`),
    locationId: text().notNull(),
    decibels: doublePrecision().notNull(),
    start: timestamp({withTimezone: true, mode: 'date'}),
    end: timestamp({withTimezone: true, mode: 'date'}),
    series: text().notNull(),
  },
  (table) => [
    index('NoiseLocationLimit_locationId_start_idx').using(
      'btree',
      table.locationId,
      table.start,
    ),
    foreignKey({
      columns: [table.locationId],
      foreignColumns: [noiseLocation.id],
      name: 'NoiseLocationLimit_locationId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
  ],
);

export const noiseProject = pgTable('NoiseProject', {
  id: text()
    .primaryKey()
    .notNull()
    .default(sql`gen_random_uuid()::text`),
  name: text().notNull(),
  start: timestamp({withTimezone: true, mode: 'date'}).notNull(),
  end: timestamp({withTimezone: true, mode: 'date'}).notNull(),
});

export const noiseLog = pgTable(
  'NoiseLog',
  {
    id: text()
      .primaryKey()
      .notNull()
      .default(sql`gen_random_uuid()::text`),
    deviceId: text().notNull(),
    measuredAt: timestamp({withTimezone: true, mode: 'date'}).notNull(),
    bands: bytea().notNull(),
    laeq: smallint().notNull(),
    lafmax: smallint().notNull(),
    lceq: smallint().notNull(),
    lcfmax: smallint().notNull(),
    lcpeak: smallint().notNull(),
    laeq30m: smallint(),
    laeq5m: smallint(),
    lceq30m: smallint(),
    lceq5m: smallint(),
  },
  (table) => [
    uniqueIndex('NoiseLog_deviceId_measuredAt_key').using(
      'btree',
      table.deviceId,
      table.measuredAt,
    ),
    foreignKey({
      columns: [table.deviceId],
      foreignColumns: [device.id],
      name: 'NoiseLog_deviceId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
  ],
);

export const noiseTag = pgTable(
  'NoiseTag',
  {
    id: text()
      .primaryKey()
      .notNull()
      .default(sql`gen_random_uuid()::text`),
    projectId: text().notNull(),
    locationId: text(),
    deviceId: text(),
    type: noiseTagType().notNull(),
    start: timestamp({withTimezone: true, mode: 'date'}).notNull(),
    end: timestamp({withTimezone: true, mode: 'date'}),
    text: text(),
    createdAt: timestamp({withTimezone: true, mode: 'date'})
      .default(sql`CURRENT_TIMESTAMP(3)`)
      .notNull(),
    createdByViewerId: text().notNull(),
    dedupeKey: text(),
  },
  (table) => [
    uniqueIndex('NoiseTag_dedupeKey_key').using('btree', table.dedupeKey),
    index('NoiseTag_projectId_start_idx').using(
      'btree',
      table.projectId,
      table.start,
    ),
    foreignKey({
      columns: [table.createdByViewerId],
      foreignColumns: [viewer.id],
      name: 'NoiseTag_createdByViewerId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
    foreignKey({
      columns: [table.deviceId],
      foreignColumns: [device.id],
      name: 'NoiseTag_deviceId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('set null'),
    foreignKey({
      columns: [table.locationId],
      foreignColumns: [noiseLocation.id],
      name: 'NoiseTag_locationId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('set null'),
    foreignKey({
      columns: [table.projectId],
      foreignColumns: [noiseProject.id],
      name: 'NoiseTag_projectId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
  ],
);

export const nonceRequest = pgTable(
  'NonceRequest',
  {
    expiresAt: timestamp({withTimezone: true, mode: 'date'}).notNull(),
    createdForId: text(),
    status: nonceRequestStatus().default('Pending').notNull(),
    id: uuid().defaultRandom().primaryKey().notNull(),
    createdForEmail: text(),
  },
  (table) => [
    foreignKey({
      columns: [table.createdForId],
      foreignColumns: [viewer.id],
      name: 'NonceRequest_createdForId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('set null'),
  ],
);

export const nonce = pgTable(
  'Nonce',
  {
    nonce: uuid().defaultRandom().primaryKey().notNull(),
    expiresAt: timestamp({withTimezone: true, mode: 'date'}).notNull(),
    createdForId: text(),
  },
  (table) => [
    foreignKey({
      columns: [table.createdForId],
      foreignColumns: [viewer.id],
      name: 'Nonce_createdForId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('set null'),
  ],
);

export const orderItem = pgTable(
  'OrderItem',
  {
    id: serial().primaryKey().notNull(),
    orderId: integer().notNull(),
    amount: integer().notNull(),
    note: text(),
    name: text().notNull(),
    perUnitPrice: integer().notNull(),
    productListId: integer(),
  },
  (table) => [
    // An order's items: drizzle loads `with: {orderItems}` as a lateral
    // subquery per order, a full scan of this table each without this.
    index('OrderItem_orderId_idx').using('btree', table.orderId),
    foreignKey({
      columns: [table.orderId],
      foreignColumns: [order.id],
      name: 'OrderItem_orderId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
    foreignKey({
      columns: [table.productListId],
      foreignColumns: [productList.id],
      name: 'OrderItem_productListId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('set null'),
  ],
);

export const product = pgTable(
  'Product',
  {
    id: serial().primaryKey().notNull(),
    name: varchar({length: 30}).notNull(),
    price: integer().notNull(),
    order: integer().notNull(),
    productListId: integer().notNull(),
    requiresDeposit: boolean().default(false).notNull(),
    diet: dietType(),
    minimumAge: minimumAge().default('NONE').notNull(),
  },
  (table) => [
    // What the devices accept (src/utils/deviceLimits.ts): the name in UTF-8
    // bytes, the price up to the largest cart total.
    check('Product_name_check', sql`octet_length(${table.name}) <= 30`),
    check(
      'Product_price_check',
      sql`${table.price} >= 0 AND ${table.price} <= 12000`,
    ),
    foreignKey({
      columns: [table.productListId],
      foreignColumns: [productList.id],
      name: 'Product_productListId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
  ],
);

export const viewerLocation = pgTable(
  'ViewerLocation',
  {
    id: text()
      .primaryKey()
      .notNull()
      .default(sql`gen_random_uuid()::text`),
    viewerId: text().notNull(),
    createdAt: timestamp({withTimezone: true, mode: 'date'}).notNull(),
    latitude: doublePrecision().notNull(),
    longitude: doublePrecision().notNull(),
    payload: jsonb().notNull(),
  },
  (table) => [
    index('ViewerLocation_viewerId_createdAt_idx').using(
      'btree',
      table.viewerId,
      table.createdAt,
    ),
    foreignKey({
      columns: [table.viewerId],
      foreignColumns: [viewer.id],
      name: 'ViewerLocation_viewerId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
  ],
);

export const productAdditives = pgTable('ProductAdditives', {
  id: text().primaryKey().notNull(),
  displayName: text().notNull(),
});

// Which additives a product contains.
export const productAdditiveLink = pgTable(
  'ProductAdditiveLink',
  {
    productId: integer().notNull(),
    productAdditiveId: text().notNull(),
  },
  (table) => [
    index('ProductAdditiveLink_productAdditiveId_idx').using(
      'btree',
      table.productAdditiveId,
    ),
    foreignKey({
      columns: [table.productId],
      foreignColumns: [product.id],
      name: 'ProductAdditiveLink_productId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    foreignKey({
      columns: [table.productAdditiveId],
      foreignColumns: [productAdditives.id],
      name: 'ProductAdditiveLink_productAdditiveId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    primaryKey({
      columns: [table.productId, table.productAdditiveId],
      name: 'ProductAdditiveLink_pkey',
    }),
  ],
);

export const bandApplicationRating = pgTable(
  'BandApplicationRating',
  {
    viewerId: text().notNull(),
    rating: integer().notNull(),
    bandApplicationId: uuid().notNull(),
  },
  (table) => [
    index('BandApplicationRating_bandApplicationId_idx').using(
      'btree',
      table.bandApplicationId,
    ),
    foreignKey({
      columns: [table.bandApplicationId],
      foreignColumns: [bandApplication.id],
      name: 'BandApplicationRating_bandApplicationId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
    foreignKey({
      columns: [table.viewerId],
      foreignColumns: [viewer.id],
      name: 'BandApplicationRating_viewerId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
    primaryKey({
      // Same column order as the production primary key (it's also the index).
      columns: [table.viewerId, table.bandApplicationId],
      name: 'BandApplicationRating_pkey',
    }),
  ],
);

// Audio similarity between band applications, computed offline (Essentia
// embeddings) and fully replaced on each import. Both directions of every pair
// are stored, so "all similarities for X" filters on `applicationId` alone.
// Values are cosine similarities, roughly 0–1 (1 = identical).
export const bandApplicationSimilarity = pgTable(
  'BandApplicationSimilarity',
  {
    applicationId: uuid().notNull(),
    otherId: uuid().notNull(),
    artist: real().notNull(),
    style: real().notNull(),
    computedAt: timestamp({withTimezone: true, mode: 'date'})
      .default(sql`CURRENT_TIMESTAMP(3)`)
      .notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.applicationId, table.otherId],
      name: 'BandApplicationSimilarity_pkey',
    }),
    check(
      'BandApplicationSimilarity_check',
      sql`${table.applicationId} <> ${table.otherId}`,
    ),
    // For the cascading deletes; the primary key covers `applicationId`.
    index('BandApplicationSimilarity_otherId_idx').using(
      'btree',
      table.otherId,
    ),
    // "Top N most similar to X" without a sort.
    index('BandApplicationSimilarity_applicationId_artist_idx').using(
      'btree',
      table.applicationId,
      table.artist.desc().nullsFirst(),
    ),
    index('BandApplicationSimilarity_applicationId_style_idx').using(
      'btree',
      table.applicationId,
      table.style.desc().nullsFirst(),
    ),
    foreignKey({
      columns: [table.applicationId],
      foreignColumns: [bandApplication.id],
      name: 'BandApplicationSimilarity_applicationId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    foreignKey({
      columns: [table.otherId],
      foreignColumns: [bandApplication.id],
      name: 'BandApplicationSimilarity_otherId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
  ],
);
