import {lazy} from 'react';
import {
  eventYear,
  festivalClock,
  festivalDayLabels,
  festivalHourLabel,
  windowSlots,
  type SalesFilter,
} from '../../utils/salesFilter';
import type {HourlyPoint, HourlySeries} from './HourlySalesChart';
import type {SalesEvent} from './SalesFilterBar';

// Recharts is only fetched once a chart first renders (see HourlySalesChart).
export const HourlySalesChart = lazy(() => import('./HourlySalesChart'));
export const StackedSharesChart = lazy(() => import('./StackedSharesChart'));

// Years compared in a chart: the newest in the accent, older ones in greys,
// darkest first.
const YEAR_COLORS = ['accent.solid', 'fg.muted', 'gray.400', 'gray.300'];

/** A series per picked festival (newest first), named by its year. */
export function yearSeries(events: SalesEvent[]): HourlySeries[] {
  return events.map((e, i) => ({
    name: e.id,
    label: eventYear(e.start),
    color: YEAR_COLORS[Math.min(i, YEAR_COLORS.length - 1)],
  }));
}

/**
 * The festival-hour axis for rows with an hour (epoch ms of its start): each
 * row with its festival hour, so years compare slot for slot, and a point per
 * hour on the axis. The axis is the hours any row falls in, so the nights in
 * between don't stretch it, and within each festival's window an hour on the
 * axis it has no row in starts as a zero (for `zeroKeys(eventId)`) rather than
 * a gap. The timezone maths is all here, so filling in values stays cheap.
 */
export function hourlyAxis<R extends {eventId: string; hour: number}>(
  rows: R[],
  events: SalesEvent[],
  filter: SalesFilter,
  zeroKeys: (eventId: string) => string[],
) {
  const clocks = new Map(events.map((e) => [e.id, festivalClock(e.start)]));
  const slotted = rows.flatMap((r) => {
    const clock = clocks.get(r.eventId);
    return clock ? [{...r, slot: clock(new Date(r.hour))}] : [];
  });
  const zeros = new Map<number, Record<string, number>>(
    slotted.map((r) => [r.slot, {}]),
  );
  for (const [eventId, slots] of windowSlots(events, filter)) {
    for (const slot of slots) {
      const point = zeros.get(slot);
      if (!point) continue;
      for (const k of zeroKeys(eventId)) point[k] = 0;
    }
  }
  return {slotted, zeros, dayLabels: festivalDayLabels(events)};
}

/** The axis's points in order, filled in by `add` for each of its rows. */
export function hourlyPoints<R>(
  axis: {
    slotted: (R & {slot: number})[];
    zeros: Map<number, Record<string, number>>;
    dayLabels: Map<number, string>;
  },
  add: (point: HourlyPoint, row: R) => void,
) {
  const points = new Map<number, HourlyPoint>(
    [...axis.zeros].map(([slot, zeros]) => [
      slot,
      {label: festivalHourLabel(axis.dayLabels, slot), ...zeros},
    ]),
  );
  for (const r of axis.slotted) add(points.get(r.slot)!, r);
  return [...points].sort(([a], [b]) => a - b).map(([, p]) => p);
}
