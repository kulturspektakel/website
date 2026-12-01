import {convertIcsCalendar, type IcsCalendar} from 'ts-ics';
import {eachDayOfInterval, format} from 'date-fns';
import {tz} from '@date-fns/tz';
import {timeZone} from '../utils/dateUtils';
import {dayKey, nextDay} from '../utils/verleih';

/** The rental calendar ("Verleih Kulturspektakel": Spülmobil, tents etc.). */
const CALENDAR_URL =
  'https://calendar.google.com/calendar/ical/c_40i3abgndbnrv3i26eu2em9fd8%40group.calendar.google.com/public/basic.ics';

const inBerlin = {in: tz(timeZone)};

// The calendar also holds other rentals; only events naming the Spülmobil
// block it. NFC so a decomposed "ü" (as some clients write it) still matches.
function isSpuelmobil(summary: string | undefined) {
  return summary?.normalize('NFC').toLowerCase().includes('spülmobil') ?? false;
}

/**
 * The calendar days (`YYYY-MM-DD`, Europe/Berlin) on which the Spülmobil is
 * booked, from `from` up to but excluding `until` (both `YYYY-MM-DD`), sorted.
 * Only the days — never what a booking is for or who made it.
 */
export function spuelmobilBookedDays(
  ics: string,
  from: string,
  until: string,
): Array<string> {
  const events = convertIcsCalendar<IcsCalendar>(undefined, ics)?.events ?? [];
  const days = new Set<string>();
  for (const event of events) {
    if (!isSpuelmobil(event.summary)) {
      continue;
    }
    const start = event.start.date;
    if (event.start.type === 'DATE') {
      // All-day: parsed as UTC midnight, with an exclusive end (DTEND is the
      // day after the last one); a missing end means a single day.
      const end = event.end?.date ?? nextDay(start);
      for (let d = start; d < end; d = nextDay(d)) {
        days.add(dayKey(d));
      }
    } else {
      // Timed: every Berlin day it touches. One ending exactly at midnight
      // doesn't touch the next day.
      const end = event.end?.date ?? start;
      const last = new Date(Math.max(start.getTime(), end.getTime() - 1));
      for (const d of eachDayOfInterval({start, end: last}, inBerlin)) {
        days.add(format(d, 'yyyy-MM-dd', inBerlin));
      }
    }
  }
  // Same-length `YYYY-MM-DD` strings compare like the dates they name.
  return [...days].filter((d) => d >= from && d < until).sort();
}

// The feed is public and changes rarely, and Google serves it `no-store`, so
// it's kept for a few minutes per server instance: client-side navigations and
// hover preloads of /verleih/anfrage then don't each wait on a fresh fetch (~0.5 s).
// Full page loads are edge-cached by the `_main` layout anyway.
const CACHE_MS = 5 * 60_000;
let cached: {at: number; ics: Promise<string>} | null = null;

export function fetchSpuelmobilCalendar(): Promise<string> {
  if (!cached || Date.now() - cached.at > CACHE_MS) {
    const ics = fetchCalendar();
    cached = {at: Date.now(), ics};
    // Don't keep a failure around for the whole TTL.
    ics.catch(() => {
      if (cached?.ics === ics) {
        cached = null;
      }
    });
  }
  return cached.ics;
}

async function fetchCalendar(): Promise<string> {
  const res = await fetch(CALENDAR_URL);
  // Throw rather than show an empty calendar: "everything's free" would be
  // the wrong thing to tell people when we just couldn't load it.
  if (!res.ok) {
    throw new Error(`Spülmobil calendar: HTTP ${res.status}`);
  }
  return res.text();
}
