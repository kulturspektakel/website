import {TZDate, tz} from '@date-fns/tz';
import {addDays, format, max, min, startOfDay} from 'date-fns';
import {de} from 'date-fns/locale';
import {z} from 'zod';
import {timeZone} from './dateUtils';

/**
 * What every sales stat (the table, the chart) is filtered by: the festivals
 * to compare, and optionally a stretch of time within them. The stretch is in
 * festival hours — hours since midnight of the festival's first day, so
 * Fr 16:00 is 16 and Sa 20:00 is 44 — rather than in dates, so the same filter
 * means the same slot in every year compared, and each festival resolves it
 * against its own dates (`resolveWindow`). `null` is open-ended.
 */
export const salesFilterSchema = z.object({
  eventIds: z.array(z.string()).min(1).max(20),
  fromHour: z.number().int().min(0).nullable(),
  toHour: z.number().int().min(0).nullable(),
});
export type SalesFilter = z.infer<typeof salesFilterSchema>;

/**
 * The filter as the pages keep it in the URL, so it survives a reload and
 * can be linked: `?events=kult2024,kult2023&from=40&to=52`. Without `events`
 * it's the latest festival; without `from`/`to`, all its hours.
 */
export type SalesSearch = {events?: string; from?: number; to?: number};

/** `validateSearch` for the sales pages: drops whatever isn't a filter. */
export function validateSalesSearch(
  search: Record<string, unknown>,
): SalesSearch {
  const hour = (v: unknown) =>
    typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : undefined;
  // The router parses an all-digit value as a number.
  const events =
    typeof search.events === 'string' || typeof search.events === 'number'
      ? String(search.events)
      : '';
  return {
    events: events || undefined,
    from: hour(search.from),
    to: hour(search.to),
  };
}

/**
 * The picked festivals whose numbers are still loading, while the numbers on
 * show are `shown`'s (placeholder data from the previous filter): those it
 * didn't cover, or all of them if the hours changed. None once they match.
 */
export function pendingEventIds(
  current: SalesFilter,
  shown: SalesFilter,
): ReadonlySet<string> {
  const sameHours =
    current.fromHour === shown.fromHour && current.toHour === shown.toHour;
  return new Set(
    current.eventIds.filter((id) => !sameHours || !shown.eventIds.includes(id)),
  );
}

/** A filter as URL search, to open another sales page on the same one. */
export function salesSearch(filter: SalesFilter): SalesSearch {
  return {
    events: filter.eventIds.join(','),
    from: filter.fromHour ?? undefined,
    to: filter.toHour ?? undefined,
  };
}

type Festival = {start: Date; end: Date};

const zone = tz(timeZone);

export function eventYear(start: Date) {
  return format(start, 'yyyy', {in: zone});
}

/**
 * Day names (Fr, Sa, So) by festival day, 0 being the first. `festivals` is
 * newest first and the latest one names the days, as they're the same
 * weekdays every year; a day only an older festival had keeps its own name.
 */
export function festivalDayLabels(festivals: Festival[]) {
  const labels = new Map<number, string>();
  for (const f of [...festivals].reverse()) {
    let i = 0;
    for (
      let day = startOfDay(f.start, {in: zone});
      day < f.end;
      day = addDays(day, 1, {in: zone})
    ) {
      labels.set(i++, format(day, 'EEEEEE', {in: zone, locale: de}));
    }
  }
  return labels;
}

/** A festival hour as the slider and the chart print it: "Sa 20:00". */
export function festivalHourLabel(
  dayLabels: Map<number, string>,
  hours: number,
) {
  const day = Math.floor(hours / 24);
  return `${dayLabels.get(day) ?? `Tag ${day + 1}`} ${hours - day * 24}:00`;
}

/**
 * For one festival, how many festival hours into it an instant is
 * (fractionally), so the same slot lines up across years. Curried so the
 * festival's first midnight is worked out once rather than per instant.
 */
export function festivalClock(festivalStart: Date) {
  const first = startOfDay(festivalStart, {in: zone}).getTime();
  return (instant: Date) => {
    const day = Math.round(
      (startOfDay(instant, {in: zone}).getTime() - first) / 86_400_000,
    );
    return (
      day * 24 +
      Number(format(instant, 'H', {in: zone})) +
      instant.getMinutes() / 60
    );
  };
}

/** The festival's own span in whole festival hours, rounded outwards. */
export function festivalHourBounds(festival: Festival) {
  const clock = festivalClock(festival.start);
  return {
    min: Math.floor(clock(festival.start)),
    max: Math.ceil(clock(festival.end)),
  };
}

/** The instant `hours` festival hours into the festival. */
function atFestivalHour(festivalStart: Date, hours: number) {
  const first = startOfDay(festivalStart, {in: zone});
  const day = Math.floor(hours / 24);
  return new TZDate(
    first.getFullYear(),
    first.getMonth(),
    first.getDate() + day,
    hours - day * 24,
    0,
    timeZone,
  );
}

/**
 * The filter's window within one festival, clipped to the festival, or null
 * if the filter lies entirely outside it.
 */
export function resolveWindow(
  festival: Festival,
  {fromHour, toHour}: Pick<SalesFilter, 'fromHour' | 'toHour'>,
): {from: Date; to: Date} | null {
  const from =
    fromHour == null
      ? festival.start
      : max([atFestivalHour(festival.start, fromHour), festival.start]);
  const to =
    toHour == null
      ? festival.end
      : min([atFestivalHour(festival.start, toHour), festival.end]);
  return from < to ? {from, to} : null;
}

const HOUR_MS = 60 * 60 * 1000;

/**
 * For each festival, the festival hours its window of the filter covers, so a
 * chart can show an hour a festival had nothing in as a zero rather than a gap.
 */
export function windowSlots(
  festivals: (Festival & {id: string})[],
  filter: Pick<SalesFilter, 'fromHour' | 'toHour'>,
) {
  const slots = new Map<string, number[]>();
  for (const f of festivals) {
    const window = resolveWindow(f, filter);
    if (!window) continue;
    const clock = festivalClock(f.start);
    const hours: number[] = [];
    const first = Math.floor(window.from.getTime() / HOUR_MS) * HOUR_MS;
    for (let t = first; t < window.to.getTime(); t += HOUR_MS) {
      hours.push(clock(new Date(t)));
    }
    slots.set(f.id, hours);
  }
  return slots;
}
