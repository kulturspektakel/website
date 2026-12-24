import {Stack, Text} from '@chakra-ui/react';
import {Suspense, useMemo} from 'react';
import {eventYear, type SalesFilter} from '../../utils/salesFilter';
import {HourlySalesChart, hourlyAxis, hourlyPoints, yearSeries} from './hourly';
import {Loading} from './Loading';
import type {SalesEvent} from './SalesFilterBar';
import {numberFormat} from './SalesTable';
import {hourlyExport, SectionHeading} from './SectionHeading';

/**
 * The cards section: how many different cards were used per festival hour,
 * with the totals over the filter's window in a caption below. A card used in
 * several hours counts in each, so the bars add up to more than the total.
 * Like the sales chart, the axis is the hours any card was used in, and a
 * festival's quiet hour within its window is a zero; one festival is bars,
 * several are a line each.
 */
export function CardsPerHour({
  rows,
  totals,
  events,
  filter,
}: {
  /** Different cards per festival and hour (epoch ms of its start). */
  rows: {eventId: string; hour: number; cards: number}[];
  /** Different cards over the whole window, by event id. */
  totals: ReadonlyMap<string, {used: number}>;
  events: SalesEvent[];
  filter: SalesFilter;
}) {
  const single = events.length === 1;

  const data = useMemo(
    () =>
      hourlyPoints(
        hourlyAxis(rows, events, filter, (eventId) => [eventId]),
        (p, r) => {
          p[r.eventId] = r.cards;
        },
      ),
    [rows, events, filter],
  );
  const series = useMemo(() => yearSeries(events), [events]);

  return (
    <Stack gap="3">
      <SectionHeading
        title="Karten"
        getRows={() => hourlyExport(data, series)}
      />
      {data.length > 0 && (
        <Suspense fallback={<Loading />}>
          <HourlySalesChart
            data={data}
            series={series}
            variant={single ? 'split' : 'compare'}
          />
        </Suspense>
      )}
      <Text fontSize="sm" color="fg.muted" textAlign="center">
        {single
          ? `${numberFormat.format(totals.get(events[0].id)?.used ?? 0)} verschiedene Karten, mit denen bezahlt oder aufgeladen wurde.`
          : `Verschiedene Karten, mit denen bezahlt oder aufgeladen wurde: ${events
              .map(
                (e) =>
                  `${eventYear(e.start)}: ${numberFormat.format(totals.get(e.id)?.used ?? 0)}`,
              )
              .join(' · ')}`}
      </Text>
    </Stack>
  );
}
