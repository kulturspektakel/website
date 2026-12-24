import {Stack, Text} from '@chakra-ui/react';
import {keepPreviousData, useQuery} from '@tanstack/react-query';
import {createServerFn} from '@tanstack/react-start';
import {eq} from 'drizzle-orm';
import {Suspense, useMemo, useState} from 'react';
import {z} from 'zod';
import {crewAuth} from '../../server/crewAuth';
import {db} from '../../server/db.server';
import {order, orderItem} from '../../server/db/schema';
import {
  festivalWindows,
  freeUnits,
  hourOf,
  units,
} from '../../server/salesWindows.server';
import type {HourlyPoint, HourlySeries} from './HourlySalesChart';
import {HourlySalesChart, hourlyAxis, hourlyPoints, yearSeries} from './hourly';
import {Loading} from './Loading';
import {SalesTable, salesTableExport, SPLIT} from './SalesTable';
import {hourlyExport, SectionHeading} from './SectionHeading';
import {
  SalesFilterBar,
  useSalesFilter,
  type SalesEvent,
} from './SalesFilterBar';
import {salesFilterSchema, type SalesFilter} from '../../utils/salesFilter';

// ---------------------------------------------------------------------------
// Server functions
// ---------------------------------------------------------------------------

/**
 * Units sold at this bude per festival, product and hour (epoch ms of the
 * hour's start), and how many of them were free. The one query every sales
 * stat is derived from: the table sums it over hours, the chart over products,
 * so they always agree and a filter change is one round trip.
 *
 * Products are the name on the order item (what the device sold it as), so
 * renamed or deleted products still show up.
 */
const getSales = createServerFn()
  .middleware([crewAuth])
  .validator(salesFilterSchema.extend({productListId: z.number().int()}))
  .handler(async ({data}) => {
    const w = await festivalWindows(data);
    if (!w) return [];
    const hour = hourOf(order.createdAt);
    return db
      .select({
        eventId: w.eventId,
        key: orderItem.name,
        label: orderItem.name,
        hour,
        units,
        free: freeUnits,
      })
      .from(orderItem)
      .innerJoin(order, eq(order.id, orderItem.orderId))
      .innerJoin(w.relation, w.contains(order.createdAt))
      .where(eq(orderItem.productListId, data.productListId))
      .groupBy(w.eventId, orderItem.name, hour);
  });

// ---------------------------------------------------------------------------
// Components
// ---------------------------------------------------------------------------

type SalesRow = Awaited<ReturnType<typeof getSales>>[number];

export function SalesStats({productListId}: {productListId: number}) {
  const salesFilter = useSalesFilter();
  const {events, selected, filter} = salesFilter;
  // Products unticked in the table, by name so they stay unticked across
  // filters. The table's sum and the chart both leave them out.
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());

  const {data: rows, isPending} = useQuery({
    queryKey: ['sales', productListId, filter],
    queryFn: () => getSales({data: {...filter!, productListId}}),
    enabled: filter != null,
    // Keep the stats up while a new filter loads instead of flashing a spinner.
    placeholderData: keepPreviousData,
  });

  if (events?.length === 0) {
    return <Text color="fg.muted">Keine Veranstaltungen</Text>;
  }
  if (!events || !filter) {
    return <Loading />;
  }
  return (
    <Stack gap="4">
      <SalesFilterBar {...salesFilter} events={events} />
      {isPending ? (
        <Loading />
      ) : !rows?.length ? (
        <Text color="fg.muted">Keine Verkäufe</Text>
      ) : (
        <>
          <SectionHeading
            title="Produkte"
            getRows={() =>
              salesTableExport(rows, 'Produkt', selected, excluded)
            }
          />
          <SalesTable
            rows={rows}
            itemLabel="Produkt"
            events={selected}
            excluded={excluded}
            onExcludedChange={setExcluded}
          />
          <HourlySales
            rows={rows}
            filter={filter}
            events={selected}
            excluded={excluded}
          />
        </>
      )}
    </Stack>
  );
}

/**
 * Units per festival hour for the ticked products, on the same filter as the
 * table. Hours are festival hours, so years compare slot for slot. The axis is
 * the hours anything sold in, in any picked festival — so the nights in
 * between don't stretch it — and within each festival's window an hour on the
 * axis it sold nothing in is a zero rather than a gap.
 */
function HourlySales({
  rows,
  filter,
  events,
  excluded,
}: {
  rows: SalesRow[];
  filter: SalesFilter;
  events: SalesEvent[];
  excluded: ReadonlySet<string>;
}) {
  const single = events.length === 1;

  // Everything that doesn't depend on which products are ticked: each row's
  // festival hour, and the axis with its zeros. The timezone maths is here, so
  // ticking a product only re-sums below.
  const axis = useMemo(
    () =>
      hourlyAxis(rows, events, filter, (eventId) =>
        single ? ['paid', 'free'] : [eventId],
      ),
    [rows, events, filter, single],
  );

  const data = useMemo(() => {
    const add = (p: HourlyPoint, k: string, n: number) => {
      p[k] = Number(p[k] ?? 0) + n;
    };
    return hourlyPoints(axis, (p, r) => {
      if (excluded.has(r.key)) return;
      if (single) {
        add(p, 'paid', r.units - r.free);
        add(p, 'free', r.free);
      } else {
        add(p, r.eventId, r.units);
      }
    });
  }, [axis, excluded, single]);

  // One festival splits each hour into paid and free, like the table's bar;
  // several compare their totals, the newest in the accent and older ones in
  // greys, darkest first.
  const series: HourlySeries[] = single
    ? SPLIT.map((s) => ({name: s.key, label: s.label, color: s.color}))
    : yearSeries(events);

  return (
    <>
      <SectionHeading
        title="Verkäufe pro Stunde"
        getRows={() => hourlyExport(data, series)}
      />
      <Suspense fallback={<Loading />}>
        <HourlySalesChart
          data={data}
          series={series}
          variant={single ? 'split' : 'compare'}
        />
      </Suspense>
    </>
  );
}
