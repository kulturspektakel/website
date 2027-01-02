// The database's enums, as plain `as const` objects plus a union type of the
// same name. Client-safe (no ORM runtime): the browser imports these, and
// `src/server/db/schema.ts` builds its `pgEnum`s from them. Adding a value:
// change it here, then `yarn db:generate` and `yarn db:migrate`.

/** Who filled out the booking form, relative to the band or DJ applying. */
export const BookingContactRole = {
  Artist: 'Artist',
  Management: 'Management',
  BookingAgency: 'BookingAgency',
  Label: 'Label',
  Other: 'Other',
} as const;
export type BookingContactRole =
  (typeof BookingContactRole)[keyof typeof BookingContactRole];

export const BandRepertoire = {
  ExclusivelyOwnSongs: 'ExclusivelyOwnSongs',
  MostlyOwnSongs: 'MostlyOwnSongs',
  MostlyCoverSongs: 'MostlyCoverSongs',
  ExclusivelyCoverSongs: 'ExclusivelyCoverSongs',
} as const;
export type BandRepertoire =
  (typeof BandRepertoire)[keyof typeof BandRepertoire];

export const CardTransactionType = {
  TopUp: 'TopUp',
  Charge: 'Charge',
  Cashout: 'Cashout',
  Repair: 'Repair',
  Donation: 'Donation',
} as const;
export type CardTransactionType =
  (typeof CardTransactionType)[keyof typeof CardTransactionType];

export const CrewCardType = {
  PHYSICAL: 'PHYSICAL',
  APPLE_WALLET: 'APPLE_WALLET',
  GOOGLE_WALLET: 'GOOGLE_WALLET',
} as const;
export type CrewCardType = (typeof CrewCardType)[keyof typeof CrewCardType];

/** The card types that are a pass in a phone's wallet. */
export type WalletCardType =
  typeof CrewCardType.APPLE_WALLET | typeof CrewCardType.GOOGLE_WALLET;

export const WALLET_CARD_TYPES: WalletCardType[] = [
  CrewCardType.APPLE_WALLET,
  CrewCardType.GOOGLE_WALLET,
];

export function isWalletCard(cardType: string): cardType is WalletCardType {
  return (WALLET_CARD_TYPES as string[]).includes(cardType);
}

/**
 * Why a CrewCard was suspended: `lost` (set by hand), `replaced` (a new card of
 * the same type was issued to the holder), `reassigned` (the chip was assigned
 * to someone else, e.g. fixing a wrong assignment).
 */
export const CrewCardSuspendedReason = {
  lost: 'lost',
  replaced: 'replaced',
  reassigned: 'reassigned',
} as const;
export type CrewCardSuspendedReason =
  (typeof CrewCardSuspendedReason)[keyof typeof CrewCardSuspendedReason];

export const DemoEmbedType = {
  Unresolvable: 'Unresolvable',
  YouTubeVideo: 'YouTubeVideo',
  YouTubePlaylist: 'YouTubePlaylist',
  BandcampAlbum: 'BandcampAlbum',
  BandcampTrack: 'BandcampTrack',
  SoundcloudUrl: 'SoundcloudUrl',
  SpotifyTrack: 'SpotifyTrack',
  SpotifyArtist: 'SpotifyArtist',
  SpotifyAlbum: 'SpotifyAlbum',
} as const;
export type DemoEmbedType = (typeof DemoEmbedType)[keyof typeof DemoEmbedType];

export const DeviceType = {
  CONTACTLESS_TERMINAL: 'CONTACTLESS_TERMINAL',
  IPAD: 'IPAD',
  NOISE_MONITOR: 'NOISE_MONITOR',
} as const;
export type DeviceType = (typeof DeviceType)[keyof typeof DeviceType];

export const DietType = {
  VEGETARIAN: 'VEGETARIAN',
  VEGAN: 'VEGAN',
} as const;
export type DietType = (typeof DietType)[keyof typeof DietType];

export const DonationSource = {
  Stripe: 'Stripe',
  Manual: 'Manual',
  Membership: 'Membership',
  Other: 'Other',
} as const;
export type DonationSource =
  (typeof DonationSource)[keyof typeof DonationSource];

export const EventType = {
  Kulturspektakel: 'Kulturspektakel',
  Other: 'Other',
  Locker: 'Locker',
} as const;
export type EventType = (typeof EventType)[keyof typeof EventType];

export const GenreCategory = {
  Rock: 'Rock',
  Pop: 'Pop',
  Indie: 'Indie',
  Reggae_Ska: 'Reggae_Ska',
  Blues_Funk_Jazz_Soul: 'Blues_Funk_Jazz_Soul',
  Folk_SingerSongwriter_Country: 'Folk_SingerSongwriter_Country',
  Elektro_HipHop: 'Elektro_HipHop',
  Hardrock_Metal_Punk: 'Hardrock_Metal_Punk',
  Other: 'Other',
  DJ: 'DJ',
} as const;
export type GenreCategory = (typeof GenreCategory)[keyof typeof GenreCategory];

export const HeardAboutBookingFrom = {
  BYon: 'BYon',
  Newspaper: 'Newspaper',
  Friends: 'Friends',
  Website: 'Website',
  Facebook: 'Facebook',
  Instagram: 'Instagram',
} as const;
export type HeardAboutBookingFrom =
  (typeof HeardAboutBookingFrom)[keyof typeof HeardAboutBookingFrom];

export const MinimumAge = {
  NONE: 'NONE',
  AGE_16: 'AGE_16',
  AGE_18: 'AGE_18',
} as const;
export type MinimumAge = (typeof MinimumAge)[keyof typeof MinimumAge];

export const NoiseTagType = {
  IGNORE: 'IGNORE',
  COMMENT: 'COMMENT',
} as const;
export type NoiseTagType = (typeof NoiseTagType)[keyof typeof NoiseTagType];

export const NonceRequestStatus = {
  Pending: 'Pending',
  Approved: 'Approved',
  Rejected: 'Rejected',
} as const;
export type NonceRequestStatus =
  (typeof NonceRequestStatus)[keyof typeof NonceRequestStatus];

export const OrderPayment = {
  CASH: 'CASH',
  BON: 'BON',
  SUM_UP: 'SUM_UP',
  VOUCHER: 'VOUCHER',
  FREE_CREW: 'FREE_CREW',
  FREE_BAND: 'FREE_BAND',
  KULT_CARD: 'KULT_CARD',
} as const;
export type OrderPayment = (typeof OrderPayment)[keyof typeof OrderPayment];

export const PreviouslyPlayed = {
  Yes: 'Yes',
  OtherFormation: 'OtherFormation',
  No: 'No',
} as const;
export type PreviouslyPlayed =
  (typeof PreviouslyPlayed)[keyof typeof PreviouslyPlayed];
