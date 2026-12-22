import {TZDate, tz} from '@date-fns/tz';
import {addDays, format, max, min, startOfDay} from 'date-fns';
import {de} from 'date-fns/locale';
import {z} from 'zod';
import {timeZone} from '../../utils/dateUtils';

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
