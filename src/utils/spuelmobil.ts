import {z} from 'zod';

// Shared by the request form, the `requestSpuelmobil` server function and the
// `create-spuelmobil-request` task, so all three agree on the request's shape
// and on how a calendar day is represented.

/**
 * What the Spülmobil is rented for — the form's "Nutzung" select, and the
 * label shown in Slack and the lager@ email.
 */
export const usage = z.enum(['privat', 'verein', 'gewerblich'], {
  error: 'Bitte wähle eine Nutzung.',
});

export type SpuelmobilUsage = z.infer<typeof usage>;

export const USAGE_LABELS: Record<SpuelmobilUsage, string> = {
  privat: 'Privat',
  verein: 'Verein/Initiative',
  gewerblich: 'Gewerblich',
};

export const USAGE_OPTIONS = usage.options.map((value) => ({
  value,
  label: USAGE_LABELS[value],
}));

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const spuelmobilRequestSchema = z.object({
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

export type SpuelmobilRequest = z.infer<typeof spuelmobilRequestSchema>;

/** A stretch of days as `YYYY-MM-DD` keys, both inclusive. */
export type DayRange = SpuelmobilRequest['range'];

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
