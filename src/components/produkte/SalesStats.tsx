import {
  Box,
  Button,
  Center,
  HStack,
  Spinner,
  Stack,
  Table,
  Text,
  VisuallyHidden,
} from '@chakra-ui/react';
import {keepPreviousData, useQuery} from '@tanstack/react-query';
import {notFound} from '@tanstack/react-router';
import {createServerFn} from '@tanstack/react-start';
import {and, desc, eq, gte, inArray, lte, sql} from 'drizzle-orm';
import {lazy, Suspense, useMemo, useState, type ReactNode} from 'react';
import {z} from 'zod';
import {crewAuth} from '../../server/crewAuth';
import {db} from '../../server/db.server';
import {event, order, orderItem} from '../../server/db/schema';
import {EventType, OrderPayment} from '../../utils/enums';
import {LuArrowDown, LuArrowUp, LuChevronDown, LuMinus} from 'react-icons/lu';
import {
  MenuCheckboxItem,
  MenuContent,
  MenuRoot,
  MenuTrigger,
} from '../chakra-snippets/menu';
import {Checkbox} from '../chakra-snippets/checkbox';
import {Slider} from '../chakra-snippets/slider';
import {Tooltip} from '../chakra-snippets/tooltip';
import {locale} from '../../utils/dateUtils';
import type {HourlyPoint, HourlySeries} from './HourlySalesChart';
import {
  eventYear,
  festivalClock,
  festivalDayLabels,
  festivalHourBounds,
  festivalHourLabel,
  resolveWindow,
  salesFilterSchema,
  type SalesFilter,
} from './salesFilter';

// ---------------------------------------------------------------------------
// Server functions
// ---------------------------------------------------------------------------

// Festivals that have started, newest first: the ones there can be sales for.
// Only from 2019 on.
const listSalesEvents = createServerFn()
  .middleware([crewAuth])
  .handler(() =>
    db
      .select({
        id: event.id,
        name: event.name,
        start: event.start,
        end: event.end,
      })
      .from(event)
      .where(
        and(
          eq(event.eventType, EventType.Kulturspektakel),
          gte(event.start, new Date('2019-01-01')),
          lte(event.start, new Date()),
        ),
      )
      .orderBy(desc(event.start)),
  );

const FREE_PAYMENTS = [
  OrderPayment.FREE_CREW,
  OrderPayment.FREE_BAND,
  OrderPayment.VOUCHER,
];

/**
 * Units sold at this bude per festival, product and hour (epoch ms of the
 * hour's start), and how many of them were free. The one query every sales
 * stat is derived from: the table sums it over hours, the chart over products,
 * so they always agree and a filter change is one round trip.
 *
 * Products are the name on the order item (what the device sold it as), so
 * renamed or deleted products still show up. Orders aren't linked to events;
 * like elsewhere (`cardUtils.server.ts`) an order belongs to the festival it
 * was placed during — here, during the filter's window of it.
 */
const getSales = createServerFn()
  .middleware([crewAuth])
  .validator(salesFilterSchema.extend({productListId: z.number().int()}))
  .handler(async ({data}) => {
    const festivals = await db
      .select({id: event.id, start: event.start, end: event.end})
      .from(event)
      .where(inArray(event.id, data.eventIds));
    if (festivals.length !== new Set(data.eventIds).size) {
      throw notFound();
    }
    const windows = festivals.flatMap((f) => {
      const w = resolveWindow(f, data);
      return w ? [{eventId: f.id, ...w}] : [];
    });
    if (windows.length === 0) return [];

    // The windows as a relation, so each order joins the festival it falls in.
    const festivalWindows = sql`(values ${sql.join(
      windows.map(
        (w) =>
          sql`(${w.eventId}, ${w.from.toISOString()}::timestamptz, ${w.to.toISOString()}::timestamptz)`,
      ),
      sql`, `,
    )}) as w(event_id, starts, ends)`;
    const eventId = sql<string>`w.event_id`;
    // Truncating in UTC is the festival-local hour too: Berlin is a whole
    // number of hours off UTC.
    const hour =
      sql<number>`extract(epoch from date_trunc('hour', ${order.createdAt}))::bigint * 1000`.mapWith(
        Number,
      );
    return db
      .select({
        eventId,
        name: orderItem.name,
        hour,
        units: sql<number>`sum(${orderItem.amount})`.mapWith(Number),
        free: sql<number>`coalesce(sum(${orderItem.amount}) filter (where ${inArray(order.payment, FREE_PAYMENTS)}), 0)`.mapWith(
          Number,
        ),
      })
      .from(orderItem)
      .innerJoin(order, eq(order.id, orderItem.orderId))
      .innerJoin(
        festivalWindows,
        sql`${order.createdAt} >= w.starts and ${order.createdAt} < w.ends`,
      )
      .where(eq(orderItem.productListId, data.productListId))
      .groupBy(eventId, orderItem.name, hour);
  });

// ---------------------------------------------------------------------------
// Components
// ---------------------------------------------------------------------------

type SalesEvent = Awaited<ReturnType<typeof listSalesEvents>>[number];
type SalesRow = Awaited<ReturnType<typeof getSales>>[number];
type Totals = {total: number; paid: number; free: number};

// One hue, two steps: what was paid for in the solid step, what was given away
// in the lighter one, so the pair reads as one quantity split in two. The
// crew's accent: blue in light mode, yellow in dark (see theme-crew.ts).
const SPLIT = [
  {key: 'paid', label: 'Bezahlt', color: 'accent.solid'},
  {key: 'free', label: 'Kostenlos', color: 'accent.muted'},
] as const;

export function SalesStats({productListId}: {productListId: number}) {
  const {data: events} = useQuery({
    queryKey: ['salesEvents'],
    queryFn: () => listSalesEvents(),
  });
  // null until something is picked: the latest festival.
  const [pickedIds, setPickedIds] = useState<string[] | null>(null);
  // Festival hours (see SalesFilter); null while the slider covers it all.
  const [range, setRange] = useState<[number, number] | null>(null);
  // Products unticked in the table, by name so they stay unticked across
  // filters. The table's sum and the chart both leave them out.
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const toggleProduct = (name: string) =>
    setExcluded((cur) => {
      const next = new Set(cur);
      if (!next.delete(name)) next.add(name);
      return next;
    });

  // Newest first, whatever order they were ticked in. Memoised, like the
  // filter, so the memos below them only recompute when these change.
  const selected = useMemo(
    () =>
      events?.filter((e) =>
        pickedIds ? pickedIds.includes(e.id) : e.id === events[0].id,
      ) ?? [],
    [events, pickedIds],
  );

  // The one filter every stat below is fed.
  const filter = useMemo<SalesFilter | null>(
    () =>
      selected.length > 0
        ? {
            eventIds: selected.map((e) => e.id),
            fromHour: range?.[0] ?? null,
            toHour: range?.[1] ?? null,
          }
        : null,
    [selected, range],
  );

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
      <SalesFilterBar
        events={events}
        selected={selected}
        onToggleEvent={(id) => {
          const ids = selected.map((e) => e.id);
          const next = ids.includes(id)
            ? ids.filter((i) => i !== id)
            : [...ids, id];
          // At least one festival stays picked.
          if (next.length > 0) setPickedIds(next);
        }}
        range={range}
        onRangeChange={setRange}
      />
      {isPending ? (
        <Loading />
      ) : !rows?.length ? (
        <Text color="fg.muted">Keine Verkäufe</Text>
      ) : (
        <>
          <ProductSalesTable
            rows={rows}
            events={selected}
            excluded={excluded}
            onToggleProduct={toggleProduct}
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

function SalesFilterBar({
  events,
  selected,
  onToggleEvent,
  range,
  onRangeChange,
}: {
  events: SalesEvent[];
  selected: SalesEvent[];
  onToggleEvent: (id: string) => void;
  range: [number, number] | null;
  onRangeChange: (range: [number, number] | null) => void;
}) {
  // The slider spans every picked festival, in festival hours, so one range
  // means the same slot in each.
  const {min, max, dayLabels} = useMemo(() => {
    const bounds = selected.map((e) => festivalHourBounds(e));
    return {
      min: Math.min(...bounds.map((b) => b.min)),
      max: Math.max(...bounds.map((b) => b.max)),
      dayLabels: festivalDayLabels(selected),
    };
  }, [selected]);
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  const committed: [number, number] = range
    ? [clamp(range[0]), clamp(range[1])]
    : [min, max];
  // Follows the thumbs while dragging (and is what shows their labels); the
  // filter, and the refetch it causes, only changes when a drag ends.
  const [draft, setDraft] = useState<[number, number] | null>(null);

  const label = (hours: number) => festivalHourLabel(dayLabels, hours);
  const years = selected.map((e) => eventYear(e.start));
  // A mark at each midnight inside the range, named after the day it starts.
  const marks = [];
  for (let h = (Math.floor(min / 24) + 1) * 24; h < max; h += 24) {
    marks.push({value: h, label: dayLabels.get(h / 24) ?? ''});
  }

  return (
    <HStack gap="4" wrap="wrap" align="center">
      <MenuRoot closeOnSelect={false}>
        <MenuTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            aria-label={`Veranstaltungen: ${years.join(', ')}`}
          >
            {years.join(', ')}
            <LuChevronDown />
          </Button>
        </MenuTrigger>
        <MenuContent>
          {events.map((e) => (
            <MenuCheckboxItem
              key={e.id}
              value={e.id}
              checked={selected.some((s) => s.id === e.id)}
              onCheckedChange={() => onToggleEvent(e.id)}
            >
              {e.name}
            </MenuCheckboxItem>
          ))}
        </MenuContent>
      </MenuRoot>
      {max > min && (
        <Slider
          flex="1"
          minW="48"
          size="sm"
          min={min}
          max={max}
          step={1}
          minStepsBetweenThumbs={1}
          value={draft ?? committed}
          marks={marks}
          // The time a thumb stands at, above it while it moves.
          thumbLabel={draft ? label : undefined}
          aria-label={['Von', 'Bis']}
          getAriaValueText={({value}) => label(value)}
          onValueChange={(e) => setDraft([e.value[0], e.value[1]])}
          onValueChangeEnd={(e) => {
            setDraft(null);
            const [from, to] = e.value;
            // The whole span is "no filter", so it keeps covering everything
            // when other festivals are picked.
            onRangeChange(from <= min && to >= max ? null : [from, to]);
          }}
        />
      )}
    </HStack>
  );
}

/**
 * A row per product, ordered by units across all picked festivals. A single
 * festival shows its total and a bar splitting it into paid and free (exact
 * numbers in the bar's tooltip). Several get a total column each (newest
 * first), with a dash for a year the product didn't sell in and each year's
 * change against the next-older one. A sum row closes every column, counting
 * only the ticked products.
 */
function ProductSalesTable({
  rows,
  events,
  excluded,
  onToggleProduct,
}: {
  rows: SalesRow[];
  events: SalesEvent[];
  excluded: ReadonlySet<string>;
  onToggleProduct: (name: string) => void;
}) {
  // The hourly rows summed per product and festival.
  const products = useMemo(() => {
    const byName = new Map<string, Map<string, Totals>>();
    for (const r of rows) {
      let byEvent = byName.get(r.name);
      if (!byEvent) byName.set(r.name, (byEvent = new Map()));
      let t = byEvent.get(r.eventId);
      if (!t) byEvent.set(r.eventId, (t = {total: 0, paid: 0, free: 0}));
      t.total += r.units;
      t.free += r.free;
      t.paid = t.total - t.free;
    }
    return [...byName]
      .map(([name, byEvent]) => ({
        name,
        byEvent,
        total: [...byEvent.values()].reduce((sum, t) => sum + t.total, 0),
      }))
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  }, [rows]);

  const single = events.length === 1;
  // A column per festival, compared with the next-older one.
  const columns = events.map((e, i) => ({
    eventId: e.id,
    label: single ? 'Gesamt' : eventYear(e.start),
    prevEventId: events[i + 1]?.id,
  }));
  const counted = products.filter((p) => !excluded.has(p.name));
  const sums = new Map(
    events.map((e) => [
      e.id,
      counted.reduce((sum, p) => sum + (p.byEvent.get(e.id)?.total ?? 0), 0),
    ]),
  );
  // The bars share one scale: the best-selling product fills the column.
  const maxTotal = single
    ? Math.max(...products.map((p) => p.byEvent.get(events[0].id)?.total ?? 0))
    : 0;

  return (
    <Table.ScrollArea borderWidth="1px" borderRadius="md">
      <Table.Root size="sm">
        <Table.Header>
          <Table.Row>
            <Table.ColumnHeader w="0" />
            <Table.ColumnHeader>Produkt</Table.ColumnHeader>
            {columns.map((c) => (
              // Equal widths so the numbers line up for comparing; wider when
              // comparing, to fit the change beside the number.
              <Table.ColumnHeader
                key={c.eventId}
                textAlign="end"
                w={single ? '24' : '36'}
                minW={single ? '24' : '36'}
              >
                {c.label}
                {!single && <GrowthSlot />}
              </Table.ColumnHeader>
            ))}
            {single && (
              <Table.ColumnHeader w="40" minW="40">
                <ShareLegend />
              </Table.ColumnHeader>
            )}
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {products.map((product) => (
            <Table.Row
              key={product.name}
              opacity={excluded.has(product.name) ? 0.5 : undefined}
            >
              <Table.Cell w="0" pe="0">
                {/* Block-level: Chakra's checkbox is inline-flex with
                    `vertical-align: top`, which seats it at the top of the
                    cell's line box rather than centred with the row. */}
                <Checkbox
                  display="flex"
                  size="sm"
                  aria-label={`${product.name} in Summe`}
                  checked={!excluded.has(product.name)}
                  onCheckedChange={() => onToggleProduct(product.name)}
                />
              </Table.Cell>
              <Table.Cell>{product.name}</Table.Cell>
              {columns.map((c) => {
                const t = product.byEvent.get(c.eventId);
                const prev = c.prevEventId
                  ? product.byEvent.get(c.prevEventId)
                  : undefined;
                return (
                  <Table.Cell
                    key={c.eventId}
                    textAlign="end"
                    color={t ? undefined : 'fg.muted'}
                  >
                    {t ? t.total : '–'}
                    {!single && (
                      <GrowthSlot>
                        {t && prev && (
                          <Growth current={t.total} previous={prev.total} />
                        )}
                      </GrowthSlot>
                    )}
                  </Table.Cell>
                );
              })}
              {single && (
                <Table.Cell>
                  <ShareBar
                    totals={product.byEvent.get(events[0].id)}
                    max={maxTotal}
                  />
                </Table.Cell>
              )}
            </Table.Row>
          ))}
        </Table.Body>
        <Table.Footer>
          <Table.Row fontWeight="semibold">
            <Table.Cell />
            <Table.Cell>Summe</Table.Cell>
            {columns.map((c) => (
              <Table.Cell key={c.eventId} textAlign="end">
                {sums.get(c.eventId)}
                {!single && (
                  <GrowthSlot>
                    {c.prevEventId && (
                      <Growth
                        current={sums.get(c.eventId)!}
                        previous={sums.get(c.prevEventId)!}
                      />
                    )}
                  </GrowthSlot>
                )}
              </Table.Cell>
            ))}
            {single && <Table.Cell />}
          </Table.Row>
        </Table.Footer>
      </Table.Root>
    </Table.ScrollArea>
  );
}

const percent = new Intl.NumberFormat(locale, {
  style: 'percent',
  maximumFractionDigits: 0,
});

function ShareLegend() {
  return (
    <HStack gap="3" fontWeight="normal" fontSize="xs" color="fg.muted">
      {SPLIT.map((s) => (
        <HStack key={s.key} gap="1">
          <Box w="2" h="2" borderRadius="sm" bg={s.color} />
          {s.label}
        </HStack>
      ))}
    </HStack>
  );
}

/**
 * The product's total as a bar's length (against the best seller), split into
 * paid and free segments, so volume and give-away share read at once.
 */
function ShareBar({totals, max}: {totals?: Totals; max: number}) {
  if (!totals || totals.total <= 0 || max <= 0) return null;
  const segments = SPLIT.filter((s) => totals[s.key] > 0);
  return (
    <Tooltip
      openOnTap
      content={`${totals.paid} bezahlt · ${totals.free} kostenlos (${percent.format(totals.free / totals.total)})`}
    >
      {/* The hit target is the whole cell height, not just the thin bar. */}
      <Box py="1.5" cursor="default">
        <HStack gap="2px" h="2" w={`${(totals.total / max) * 100}%`} minW="1">
          {segments.map((s, i) => (
            <Box
              key={s.key}
              h="full"
              flex={totals[s.key]}
              minW="2px"
              bg={s.color}
              // Rounded at the bar's two outer ends, square at the gap.
              borderStartRadius={i === 0 ? '2px' : undefined}
              borderEndRadius={i === segments.length - 1 ? '2px' : undefined}
            />
          ))}
        </HStack>
      </Box>
    </Tooltip>
  );
}

/**
 * Change against the next-older compared year. Small bases make big
 * percentages out of nothing, so below `MIN_GROWTH_BASE` it's shown muted.
 */
const MIN_GROWTH_BASE = 20;

/**
 * A fixed-width slot after the number, the same in every row (and the header)
 * whether or not it holds a change, so each row stays one line and the numbers
 * and the changes each line up in their own column.
 */
function GrowthSlot({children}: {children?: ReactNode}) {
  return (
    <Box
      as="span"
      display="inline-block"
      w="16"
      ms="2"
      textAlign="start"
      verticalAlign="middle"
    >
      {children}
    </Box>
  );
}

// Chakra's `green.fg`/`red.fg` are the pastel 300 steps in dark mode, which
// wash out on the crew's dark ground; the 400 steps are clearly coloured there
// and still well above text contrast. Light mode keeps the 700 steps, as
// brighter ones fall below text contrast on the light ground.
const GROWTH_UP = {base: 'green.700', _dark: 'green.400'};
const GROWTH_DOWN = {base: 'red.700', _dark: 'red.400'};

function Growth({current, previous}: {current: number; previous: number}) {
  if (previous <= 0) return null;
  const change = (current - previous) / previous;
  const rounded = Math.round(change * 100);
  const Icon = rounded > 0 ? LuArrowUp : rounded < 0 ? LuArrowDown : LuMinus;
  const color =
    previous < MIN_GROWTH_BASE || rounded === 0
      ? 'fg.muted'
      : rounded > 0
        ? GROWTH_UP
        : GROWTH_DOWN;
  return (
    <HStack
      as="span"
      display="inline-flex"
      gap="0.5"
      fontSize="xs"
      fontWeight="normal"
      color={color}
    >
      <Icon aria-hidden />
      <VisuallyHidden>
        {rounded > 0 ? 'plus' : rounded < 0 ? 'minus' : ''}
      </VisuallyHidden>
      {percent.format(Math.abs(change))}
    </HStack>
  );
}

// Recharts is only fetched once the chart first renders (see HourlySalesChart).
const HourlySalesChart = lazy(() => import('./HourlySalesChart'));

const HOUR_MS = 60 * 60 * 1000;

const YEAR_COLORS = ['accent.solid', 'fg.muted', 'gray.400', 'gray.300'];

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
  const base = useMemo(() => {
    const clocks = new Map(events.map((e) => [e.id, festivalClock(e.start)]));
    const slotted = rows.flatMap((r) => {
      const clock = clocks.get(r.eventId);
      return clock ? [{...r, slot: clock(new Date(r.hour))}] : [];
    });
    const zeros = new Map<number, Record<string, number>>(
      slotted.map((r) => [r.slot, {}]),
    );
    for (const e of events) {
      const window = resolveWindow(e, filter);
      if (!window) continue;
      const clock = clocks.get(e.id)!;
      const first = Math.floor(window.from.getTime() / HOUR_MS) * HOUR_MS;
      for (let t = first; t < window.to.getTime(); t += HOUR_MS) {
        const point = zeros.get(clock(new Date(t)));
        if (!point) continue;
        for (const k of single ? ['paid', 'free'] : [e.id]) point[k] = 0;
      }
    }
    return {slotted, zeros, dayLabels: festivalDayLabels(events)};
  }, [rows, events, filter, single]);

  const data = useMemo(() => {
    const points = new Map<number, HourlyPoint>(
      [...base.zeros].map(([slot, zeros]) => [
        slot,
        {label: festivalHourLabel(base.dayLabels, slot), ...zeros},
      ]),
    );
    const add = (p: HourlyPoint, k: string, n: number) => {
      p[k] = Number(p[k] ?? 0) + n;
    };
    for (const r of base.slotted) {
      if (excluded.has(r.name)) continue;
      const p = points.get(r.slot)!;
      if (single) {
        add(p, 'paid', r.units - r.free);
        add(p, 'free', r.free);
      } else {
        add(p, r.eventId, r.units);
      }
    }
    return [...points].sort(([a], [b]) => a - b).map(([, p]) => p);
  }, [base, excluded, single]);

  // One festival splits each hour into paid and free, like the table's bar;
  // several compare their totals, the newest in the accent and older ones in
  // greys, darkest first.
  const series: HourlySeries[] = single
    ? SPLIT.map((s) => ({name: s.key, label: s.label, color: s.color}))
    : events.map((e, i) => ({
        name: e.id,
        label: eventYear(e.start),
        color: YEAR_COLORS[Math.min(i, YEAR_COLORS.length - 1)],
      }));

  return (
    <Suspense fallback={<Loading />}>
      <HourlySalesChart
        data={data}
        series={series}
        variant={single ? 'split' : 'compare'}
      />
    </Suspense>
  );
}

function Loading() {
  return (
    <Center py="6">
      <Spinner />
    </Center>
  );
}
