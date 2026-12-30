import {
  BandRepertoire,
  BookingContactRole,
  HeardAboutBookingFrom,
  PreviouslyPlayed,
} from './enums';

// How the crew pages (the application detail, the booking stats) name the
// application form's answers. The form words its options for the applicants.

export const PREVIOUSLY_PLAYED_LABELS: Record<PreviouslyPlayed, string> = {
  [PreviouslyPlayed.Yes]: 'Ja',
  [PreviouslyPlayed.OtherFormation]: 'In einer anderen Band',
  [PreviouslyPlayed.No]: 'Nein',
};

export const REPERTOIRE_LABELS: Record<BandRepertoire, string> = {
  [BandRepertoire.ExclusivelyOwnSongs]: 'Nur eigene Songs',
  [BandRepertoire.MostlyOwnSongs]: 'Hauptsächlich eigene Songs',
  [BandRepertoire.MostlyCoverSongs]: 'Hauptsächlich Coversongs',
  [BandRepertoire.ExclusivelyCoverSongs]: 'Nur Coversongs',
};

export const HEARD_ABOUT_LABELS: Record<HeardAboutBookingFrom, string> = {
  [HeardAboutBookingFrom.BYon]: 'BY-on',
  [HeardAboutBookingFrom.Facebook]: 'Facebook',
  [HeardAboutBookingFrom.Instagram]: 'Instagram',
  [HeardAboutBookingFrom.Friends]: 'Freunde / Bekannte',
  [HeardAboutBookingFrom.Newspaper]: 'Zeitung',
  [HeardAboutBookingFrom.Website]: 'Webseite',
};

const CONTACT_ROLE_LABELS: Record<BookingContactRole, string> = {
  [BookingContactRole.Artist]: 'Bandmitglied',
  [BookingContactRole.Management]: 'Management',
  [BookingContactRole.BookingAgency]: 'Booking-Agentur',
  [BookingContactRole.Label]: 'Label',
  [BookingContactRole.Other]: 'Sonstiges',
};

// Used by the form and the crew side alike. "Künstler:in" for DJs and
// one-person acts: "Bandmitglied" made a solo act pick "Sonstiges".
export function contactRoleLabel(
  role: BookingContactRole,
  isSoloOrDJ: boolean,
) {
  return role === BookingContactRole.Artist && isSoloOrDJ
    ? 'Künstler:in'
    : CONTACT_ROLE_LABELS[role];
}

// Per-star labels for the booking team's 1–4 rating.
export const RATING_LABELS = [
  'auf keinen Fall',
  'eher nicht',
  'eher schon',
  'auf jeden Fall',
];

/** Distance buckets in km, as upper bounds; beyond the last is "more". */
export const DISTANCE_BOUNDS = [50, 150, 300] as const;

/** Which applications the booking stats are over: bands, DJs, or both. */
export const APPLICANT_KINDS = [
  {value: 'bands', label: 'Bands'},
  {value: 'djs', label: 'DJs'},
  {value: 'all', label: 'Bands & DJs'},
] as const;
export type ApplicantKind = (typeof APPLICANT_KINDS)[number]['value'];
