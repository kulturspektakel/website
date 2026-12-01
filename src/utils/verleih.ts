import {z} from 'zod';

// Shared by the request form, the `requestRental` server function and the
// `create-rental-request` task, so all three agree on the request's shape
// and on how a calendar day is represented.

/** What's being asked for. Only the Spülmobil has its bookings in the calendar. */
export const item = z.enum(['spuelmobil', 'zelte', 'anderes']);

export type RentalItem = z.infer<typeof item>;

export const ITEM_LABELS: Record<RentalItem, string> = {
  spuelmobil: 'Spülmobil',
  zelte: 'Zelte',
  anderes: 'Anderes',
};

export const ITEM_OPTIONS = item.options.map((value) => ({
  value,
  label: ITEM_LABELS[value],
}));

/**
 * The items an `?items=spuelmobil,zelte` search param names, to pre-select
 * them in the form; also takes the JSON array form (`?items=["zelte"]`), which
 * the router parses into an array. Unknown values are dropped.
 */
export function parseItemsParam(value: unknown): Array<RentalItem> {
  const values =
    typeof value === 'string'
      ? value.split(',')
      : Array.isArray(value)
        ? value
        : [];
  return item.options.filter((i) => values.includes(i));
}

/** "Spülmobil, Zelte" — in the form's option order, whatever order they were ticked in. */
export function itemsLabel(items: Array<RentalItem>) {
  return item.options
    .filter((i) => items.includes(i))
    .map((i) => ITEM_LABELS[i])
    .join(', ');
}

/**
 * What it's rented for — the form's "Nutzung" select, and the
 * label shown in Slack and the lager@ email.
 */
export const usage = z.enum(['privat', 'verein', 'gewerblich'], {
  error: 'Bitte wähle eine Nutzung.',
});

export type RentalUsage = z.infer<typeof usage>;

export const USAGE_LABELS: Record<RentalUsage, string> = {
  privat: 'Privat',
  verein: 'Verein/Initiative',
  gewerblich: 'Gewerblich',
};

export const USAGE_OPTIONS = usage.options.map((value) => ({
  value,
  label: USAGE_LABELS[value],
}));

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const rentalRequestSchema = z.object({
  items: z.array(item).min(1, 'Bitte wähle aus, was du ausleihen möchtest.'),
  // The range picked in the availability calendar, both days inclusive.
  range: z
    .object(
      {start: day, end: day},
      {error: 'Bitte wähle im Kalender einen Zeitraum.'},
    )
    // Same-length `YYYY-MM-DD` strings compare like the dates they name.
    .refine(({start, end}) => start <= end),
  name: z.string().trim().min(1, 'Bitte gib deinen Namen an.'),
  email: z.email('Bitte gib eine gültige E-Mail-Adresse an.'),
  usage,
  message: z.string().trim().min(1, 'Bitte schreib uns eine Nachricht.'),
});

export type RentalRequest = z.infer<typeof rentalRequestSchema>;

/** A stretch of days as `YYYY-MM-DD` keys, both inclusive. */
export type DayRange = RentalRequest['range'];

// Days are plain `YYYY-MM-DD` calendar dates (already resolved to
// Europe/Berlin where they come from), so all date math on them runs in UTC
// and can't be shifted by the timezone of the browser or server.
const DAY_MS = 864e5;

export function parseDay(key: string) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function dayKey(date: Date) {
  return date.toISOString().slice(0, 10);
}

export function nextDay(date: Date) {
  return new Date(date.getTime() + DAY_MS);
}

export function dayCount({start, end}: DayRange) {
  return (
    Math.round((parseDay(end).getTime() - parseDay(start).getTime()) / DAY_MS) +
    1
  );
}
