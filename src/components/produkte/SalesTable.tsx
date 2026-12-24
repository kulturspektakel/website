import {
  Box,
  chakra,
  HStack,
  Skeleton,
  Table,
  VisuallyHidden,
} from '@chakra-ui/react';
import {useMemo, useState, type ReactNode} from 'react';
import {
  LuArrowDown,
  LuArrowUp,
  LuChevronDown,
  LuChevronUp,
  LuMinus,
} from 'react-icons/lu';
import {formatCents} from '../../utils/currency';
import {locale} from '../../utils/dateUtils';
import {Checkbox} from '../chakra-snippets/checkbox';
import {Tooltip} from '../chakra-snippets/tooltip';
import type {SalesEvent} from './SalesFilterBar';
import type {ExportRow} from './SectionHeading';
import {eventYear} from '../../utils/salesFilter';

export const numberFormat = new Intl.NumberFormat(locale);
export const percentFormat = new Intl.NumberFormat(locale, {
  style: 'percent',
  maximumFractionDigits: 0,
});

/** `Growth`'s default `minBase`: 20 units. */
const MIN_GROWTH_BASE = 20;

type Totals = {
  total: number;
  paid: number;
  free: number;
  revenue: number;
  freeValue: number;
  orders: number;
};

const NO_TOTALS: Totals = {
  total: 0,
  paid: 0,
  free: 0,
  revenue: 0,
  freeValue: 0,
  orders: 0,
};

function addTotals(a: Totals, b: Totals): Totals {
  return {
    total: a.total + b.total,
    paid: a.paid + b.paid,
    free: a.free + b.free,
    revenue: a.revenue + b.revenue,
    freeValue: a.freeValue + b.freeValue,
    orders: a.orders + b.orders,
  };
}

// One hue, two steps: what was paid for in the solid step, what was given away
// in the lighter one, so the pair reads as one quantity split in two. The
// crew's accent: blue in light mode, yellow in dark (see theme-crew.ts).
export const SPLIT = [
  {key: 'paid', label: 'Bezahlt', color: 'accent.solid'},
  {key: 'free', label: 'Kostenlos', color: 'accent.muted'},
] as const;

/** Units sold of one item (a product, a bude) at one festival. */
export type SalesTableRow = {
  eventId: string;
  key: string;
  label: string;
  units: number;
  free: number;
  // Needed for `measure="revenue"` and `"free"`:
  /** What the paid units brought in, in cents. */
  revenue?: number;
  /** What the free units would have cost at list price, in cents. */
  freeValue?: number;
  /** How many orders: paid ones for revenue, free ones for free. */
  orders?: number;
};

/**
 * What the table counts: units sold, what they brought in, or what was given
 * away at list price (cents; for rows of free items, value in `freeValue`).
 */
type Measure = 'units' | 'revenue' | 'free';

type Item = ReturnType<typeof sumByItem>[number];

/**
 * The rows summed per item and festival, best-selling first by `value`
 * (across all festivals), as the table and its export show them.
 */
function sumByItem(rows: SalesTableRow[], value: (t: Totals) => number) {
  const byKey = new Map<
    string,
    {label: string; byEvent: Map<string, Totals>}
  >();
  for (const r of rows) {
    let item = byKey.get(r.key);
    if (!item) byKey.set(r.key, (item = {label: r.label, byEvent: new Map()}));
    item.byEvent.set(
      r.eventId,
      addTotals(item.byEvent.get(r.eventId) ?? NO_TOTALS, {
        total: r.units,
        paid: r.units - r.free,
        free: r.free,
        revenue: r.revenue ?? 0,
        freeValue: r.freeValue ?? 0,
        orders: r.orders ?? 0,
      }),
    );
  }
  return [...byKey]
    .map(([key, {label, byEvent}]) => ({
      key,
      label,
      byEvent,
      total: [...byEvent.values()].reduce((sum, t) => sum + value(t), 0),
    }))
    .sort((a, b) => b.total - a.total || a.label.localeCompare(b.label));
}

/**
 * The table as rows to copy: per item its numbers for each festival (empty
 * where it didn't sell), and whether it's ticked.
 */
export function salesTableExport(
  rows: SalesTableRow[],
  itemLabel: string,
  events: SalesEvent[],
  excluded: ReadonlySet<string>,
  measure: Measure = 'units',
): ExportRow[] {
  const m = MEASURES[measure];
  return sumByItem(rows, m.value).map((item) => {
    const row: ExportRow = {[itemLabel]: item.label};
    for (const e of events) {
      Object.assign(
        row,
        m.exportCells(eventYear(e.start), item.byEvent.get(e.id)),
      );
    }
    row['In Summe'] = excluded.has(item.key) ? 'nein' : 'ja';
    return row;
  });
}

const NO_PENDING: ReadonlySet<string> = new Set();

/**
 * A row per item (product, bude, kind of free order; by `key`), ordered by
 * the `measure` across all picked festivals, or by the column header clicked.
 * `rows` may hold several per item and festival (e.g. one per hour); they're
 * summed. A single festival shows its total, the measure's detail columns,
 * and (units, revenue) a bar splitting its units into paid and free (exact
 * numbers in the bar's tooltip). Several get a
 * total column each (newest first), with a dash for a year the item didn't
 * sell in and each year's change against the next-older one. A sum row closes
 * every column, counting only the ticked items. A `pending` festival is still
 * loading and shows skeletons.
 */
export function SalesTable({
  rows,
  itemLabel,
  events,
  excluded,
  onExcludedChange,
  pending = NO_PENDING,
  measure = 'units',
  renderLabel = (item) => item.label,
}: {
  rows: SalesTableRow[];
  /** The first column's header: "Produkt", "Bude". */
  itemLabel: string;
  events: SalesEvent[];
  excluded: ReadonlySet<string>;
  /** Items unticked: left out of the sums, and kept across refetches. */
  onExcludedChange: (excluded: ReadonlySet<string>) => void;
  /** Festivals whose numbers are still loading (see `pendingEventIds`). */
  pending?: ReadonlySet<string>;
  measure?: Measure;
  /** An item's first cell, e.g. a link; its label by default. */
  renderLabel?: (item: {key: string; label: string}) => ReactNode;
}) {
  const m = MEASURES[measure];
  const single = events.length === 1;
  const details = single ? m.details : NO_DETAILS;

  // What each sortable column sorts by, under its key. A sort whose column is
  // gone (the filter changed) finds nothing here and keeps the default order.
  const sortValues = useMemo(() => {
    const values = new Map<string, (item: Item) => number | string | null>([
      [LABEL_SORT, (item) => item.label],
    ]);
    for (const e of events) {
      values.set(eventSort(e.id), (item) => {
        const t = item.byEvent.get(e.id);
        return t ? m.value(t) : null;
      });
    }
    for (const d of details) {
      values.set(detailSort(d), (item) => {
        const t = item.byEvent.get(events[0].id);
        return t ? d.sort(t) : null;
      });
    }
    return values;
  }, [events, details, m]);
  // The column clicked to sort by; none keeps the default, best-selling first.
  const [sort, setSort] = useState<Sort | null>(null);
  const products = useMemo(() => {
    const items = sumByItem(rows, m.value);
    const of = sort && sortValues.get(sort.key);
    if (!of) return items;
    const dir = sort.desc ? -1 : 1;
    return items.sort((a, b) => {
      const [x, y] = [of(a), of(b)];
      // Items without a value go last either way.
      if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1;
      return (
        dir *
        (typeof x === 'string' ? x.localeCompare(String(y)) : x - Number(y))
      );
    });
  }, [rows, m, sort, sortValues]);
  // Click: numbers biggest first, names A–Z; again: reversed; then default.
  const sortProps = (key: string) => ({
    sorted:
      sort?.key === key
        ? sort.desc
          ? ('descending' as const)
          : ('ascending' as const)
        : undefined,
    onClick: () =>
      setSort((s) => {
        const firstDesc = key !== LABEL_SORT;
        if (s?.key !== key) return {key, desc: firstDesc};
        if (s.desc === firstDesc) return {key, desc: !firstDesc};
        return null;
      }),
  });

  // A column per festival, compared with the next-older one.
  const columns: Column[] = events.map((e, i) => ({
    eventId: e.id,
    label: single ? m.singleLabel : eventYear(e.start),
    prevEventId: events[i + 1]?.id,
    pending: pending.has(e.id),
    prevPending: events[i + 1] != null && pending.has(events[i + 1].id),
    // Room for the change beside the number; the oldest has none to show.
    slot: i < events.length - 1,
  }));
  const counted = products.filter((p) => !excluded.has(p.key));
  // Ticks or unticks every item shown, leaving other excluded keys (items not
  // in the current rows) as they are.
  const setAll = (tick: boolean) => {
    const next = new Set(excluded);
    for (const p of products) {
      if (tick) next.delete(p.key);
      else next.add(p.key);
    }
    onExcludedChange(next);
  };
  const toggle = (key: string) => {
    const next = new Set(excluded);
    if (!next.delete(key)) next.add(key);
    onExcludedChange(next);
  };
  const sums = new Map(
    events.map((e) => [
      e.id,
      counted.reduce(
        (sum, p) => addTotals(sum, p.byEvent.get(e.id) ?? NO_TOTALS),
        NO_TOTALS,
      ),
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
            <Table.ColumnHeader w="0" pe="0">
              <Checkbox
                display="flex"
                size="sm"
                aria-label="Alle in Summe"
                checked={
                  counted.length === products.length
                    ? true
                    : counted.length === 0
                      ? false
                      : 'indeterminate'
                }
                // From partly ticked, a click ticks all.
                onCheckedChange={() => setAll(counted.length < products.length)}
              />
            </Table.ColumnHeader>
            <SortHeader {...sortProps(LABEL_SORT)}>{itemLabel}</SortHeader>
            {columns.map((c) => (
              // Equal widths so the numbers line up for comparing; wider when
              // comparing, to fit the change beside the number.
              <SortHeader
                key={c.eventId}
                end
                width={m.width(c.slot)}
                after={c.slot && <GrowthSlot />}
                {...sortProps(eventSort(c.eventId))}
              >
                {c.label}
              </SortHeader>
            ))}
            {details.map((d) => (
              <SortHeader
                key={d.label}
                end
                width="28"
                {...sortProps(detailSort(d))}
              >
                <Tooltip content={d.description}>
                  <span>{d.label}</span>
                </Tooltip>
              </SortHeader>
            ))}
            {single && m.shareBar && (
              <Table.ColumnHeader w="40" minW="40">
                <ShareLegend />
              </Table.ColumnHeader>
            )}
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {products.map((product) => (
            <Table.Row
              key={product.key}
              opacity={excluded.has(product.key) ? 0.5 : undefined}
            >
              <Table.Cell w="0" pe="0">
                {/* Block-level: Chakra's checkbox is inline-flex with
                    `vertical-align: top`, which seats it at the top of the
                    cell's line box rather than centred with the row. */}
                <Checkbox
                  display="flex"
                  size="sm"
                  aria-label={`${product.label} in Summe`}
                  checked={!excluded.has(product.key)}
                  onCheckedChange={() => toggle(product.key)}
                />
              </Table.Cell>
              <Table.Cell>{renderLabel(product)}</Table.Cell>
              {columns.map((c) => (
                <AmountCell
                  key={c.eventId}
                  column={c}
                  measure={m}
                  current={product.byEvent.get(c.eventId)}
                  previous={
                    c.prevEventId
                      ? product.byEvent.get(c.prevEventId)
                      : undefined
                  }
                />
              ))}
              {single && (
                <DetailCells
                  totals={product.byEvent.get(events[0].id)}
                  pending={columns[0].pending}
                  details={details}
                  bar={
                    m.shareBar
                      ? (t) => (
                          <ShareBar
                            paid={t.paid}
                            free={t.free}
                            max={maxTotal}
                          />
                        )
                      : undefined
                  }
                />
              )}
            </Table.Row>
          ))}
        </Table.Body>
        <Table.Footer>
          <Table.Row fontWeight="semibold" borderTopWidth="2px">
            <Table.Cell />
            <Table.Cell>Summe</Table.Cell>
            {columns.map((c) => (
              <AmountCell
                key={c.eventId}
                column={c}
                measure={m}
                current={sums.get(c.eventId)}
                previous={c.prevEventId ? sums.get(c.prevEventId) : undefined}
              />
            ))}
            {single && (
              <DetailCells
                totals={sums.get(events[0].id)}
                pending={columns[0].pending}
                details={details}
                bar={m.shareBar ? () => null : undefined}
              />
            )}
          </Table.Row>
        </Table.Footer>
      </Table.Root>
    </Table.ScrollArea>
  );
}

type Column = {
  eventId: string;
  label: string;
  prevEventId?: string;
  pending: boolean;
  prevPending: boolean;
  slot: boolean;
};

/**
 * A festival's amount, with its change against the next-older one beside it;
 * a dash where there's none, a skeleton while it loads.
 */
function AmountCell({
  column,
  measure: m,
  current,
  previous,
}: {
  column: Column;
  measure: MeasureConfig;
  current?: Totals;
  previous?: Totals;
}) {
  if (column.pending) return <SkeletonCell />;
  return (
    <Table.Cell textAlign="end" color={current ? undefined : 'fg.muted'}>
      {current ? m.format(m.value(current)) : '–'}
      {column.slot && (
        <GrowthSlot>
          {current && previous && !column.prevPending && (
            <Growth
              current={m.value(current)}
              previous={m.value(previous)}
              minBase={m.minGrowthBase}
            />
          )}
        </GrowthSlot>
      )}
    </Table.Cell>
  );
}

/** The share of the list-price value that was given away. */
const freeShare = (t: Totals) =>
  t.revenue + t.freeValue > 0 ? t.freeValue / (t.revenue + t.freeValue) : 0;

/** A column a single festival gets after its amount. */
type Detail = {
  label: string;
  description: string;
  value: (t: Totals) => string;
  /** What the column sorts by. */
  sort: (t: Totals) => number | null;
};

const NO_DETAILS: Detail[] = [];

type MeasureConfig = {
  value: (t: Totals) => number;
  format: (n: number) => string;
  /** The amount column's header when there's a single festival. */
  singleLabel: string;
  /** A festival column's width, with room for the change (`slot`) or not. */
  width: (slot: boolean) => string;
  /** Below this, a change is shown muted (see `Growth`). */
  minGrowthBase: number;
  details: Detail[];
  /** Whether a single festival gets the bar splitting units paid and free. */
  shareBar: boolean;
  /** A festival's cells in the export (`undefined`: it didn't sell). */
  exportCells: (year: string, t?: Totals) => ExportRow;
};

const MEASURES: Record<Measure, MeasureConfig> = {
  units: {
    value: (t) => t.total,
    format: String,
    singleLabel: 'Gesamt',
    width: (slot) => (slot ? '36' : '24'),
    minGrowthBase: MIN_GROWTH_BASE,
    details: NO_DETAILS,
    shareBar: true,
    exportCells: (year, t) => ({
      [year]: t?.total ?? null,
      [`${year} bezahlt`]: t?.paid ?? null,
      [`${year} kostenlos`]: t?.free ?? null,
    }),
  },
  revenue: {
    value: (t) => t.revenue,
    format: formatCents,
    singleLabel: 'Umsatz',
    // Euros take more room than unit counts.
    width: (slot) => (slot ? '40' : '28'),
    // 50 €, as units' 20 is next to nothing in cents.
    minGrowthBase: 5000,
    details: [
      {
        label: 'Kostenlos',
        description:
          'Anteil am Warenwert, der kostenlos ausgegeben wurde (Crew, Bands, Gutscheine), zum Listenpreis',
        value: (t) => percentFormat.format(freeShare(t)),
        sort: freeShare,
      },
      {
        label: 'Bestellungen',
        description: 'Bezahlte Bestellungen',
        value: (t) => numberFormat.format(t.orders),
        sort: (t) => t.orders,
      },
      {
        label: 'Ø Bestellung',
        description: 'Umsatz pro bezahlter Bestellung',
        value: (t) => (t.orders > 0 ? formatCents(t.revenue / t.orders) : '–'),
        sort: (t) => (t.orders > 0 ? t.revenue / t.orders : null),
      },
    ],
    shareBar: true,
    exportCells: (year, t) => ({
      [year]: t ? t.revenue / 100 : null,
      [`${year} kostenlos`]: t ? t.freeValue / 100 : null,
      [`${year} Bestellungen`]: t?.orders ?? null,
    }),
  },
  free: {
    value: (t) => t.freeValue,
    format: formatCents,
    singleLabel: 'Warenwert',
    width: (slot) => (slot ? '40' : '28'),
    minGrowthBase: 5000,
    details: [
      {
        label: 'Produkte',
        description: 'Kostenlos ausgegebene Stück',
        value: (t) => numberFormat.format(t.total),
        sort: (t) => t.total,
      },
      {
        label: 'Bestellungen',
        description: 'Kostenlose Bestellungen',
        value: (t) => numberFormat.format(t.orders),
        sort: (t) => t.orders,
      },
      {
        label: 'Ø Bestellung',
        description: 'Warenwert pro Bestellung, zum Listenpreis',
        value: (t) =>
          t.orders > 0 ? formatCents(t.freeValue / t.orders) : '–',
        sort: (t) => (t.orders > 0 ? t.freeValue / t.orders : null),
      },
    ],
    // Everything in it is free.
    shareBar: false,
    exportCells: (year, t) => ({
      [year]: t ? t.freeValue / 100 : null,
      [`${year} Produkte`]: t?.total ?? null,
      [`${year} Bestellungen`]: t?.orders ?? null,
    }),
  },
};

/** The column sorted by (a key from `sortValues`), and which way. */
type Sort = {key: string; desc: boolean};
const LABEL_SORT = 'label';
const eventSort = (eventId: string) => `event:${eventId}`;
const detailSort = (d: Detail) => `detail:${d.label}`;

/**
 * A column header whose label is a button that sorts by its column, with an
 * arrow when it does. `end`: right-aligned, with the arrow before the label so
 * the label stays over its numbers. `after` follows the button (e.g. the
 * change's slot).
 */
export function SortHeader({
  sorted,
  onClick,
  end = false,
  width,
  after,
  children,
}: {
  sorted?: 'ascending' | 'descending';
  onClick: () => void;
  end?: boolean;
  width?: string;
  after?: ReactNode;
  children: ReactNode;
}) {
  const Arrow = sorted === 'ascending' ? LuChevronUp : LuChevronDown;
  const arrow = (
    <Box
      as="span"
      display="inline-flex"
      visibility={sorted ? 'visible' : 'hidden'}
      aria-hidden
    >
      <Arrow />
    </Box>
  );
  return (
    <Table.ColumnHeader
      textAlign={end ? 'end' : undefined}
      w={width}
      minW={width}
      aria-sort={sorted}
    >
      <chakra.button
        type="button"
        onClick={onClick}
        display="inline-flex"
        alignItems="center"
        gap="0.5"
        font="inherit"
        color="inherit"
        cursor="pointer"
        _hover={{color: 'fg'}}
      >
        {end && arrow}
        {children}
        {!end && arrow}
      </chakra.button>
      {after}
    </Table.ColumnHeader>
  );
}

/**
 * A single festival's cells after its amount: the details, then the bar's
 * cell if there's a `bar` (it may render nothing, as in the sum row).
 */
function DetailCells({
  totals,
  pending,
  details,
  bar,
}: {
  totals?: Totals;
  pending: boolean;
  details: Detail[];
  bar?: (totals: Totals) => ReactNode;
}) {
  if (pending) {
    return (
      <>
        {details.map((d) => (
          <SkeletonCell key={d.label} />
        ))}
        {bar && <SkeletonCell />}
      </>
    );
  }
  return (
    <>
      {details.map((d) => (
        <Table.Cell
          key={d.label}
          textAlign="end"
          color={totals ? undefined : 'fg.muted'}
        >
          {totals ? d.value(totals) : '–'}
        </Table.Cell>
      ))}
      {bar && <Table.Cell>{totals && bar(totals)}</Table.Cell>}
    </>
  );
}

/** A number cell whose festival is still loading. */
export function SkeletonCell({w = '12'}: {w?: string}) {
  return (
    <Table.Cell>
      <Skeleton h="5" w={w} ms="auto" />
    </Table.Cell>
  );
}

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
 * The item's units as a bar's length (against the best seller), split into
 * paid and free segments, so volume and give-away share read at once. Units
 * even in euro tables: what was handed out, not what it was worth.
 */
function ShareBar({
  paid,
  free,
  max,
}: {
  paid: number;
  free: number;
  max: number;
}) {
  const total = paid + free;
  if (total <= 0 || max <= 0) return null;
  const parts = {paid, free};
  const segments = SPLIT.filter((s) => parts[s.key] > 0);
  return (
    <Tooltip
      openOnTap
      content={`${numberFormat.format(paid)} bezahlt · ${numberFormat.format(free)} kostenlos (${percentFormat.format(free / total)})`}
    >
      {/* The hit target is the whole cell height, not just the thin bar. */}
      <Box py="1.5" cursor="default">
        <HStack gap="2px" h="2" w={`${(total / max) * 100}%`} minW="1">
          {segments.map((s, i) => (
            <Box
              key={s.key}
              h="full"
              flex={parts[s.key]}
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

/**
 * Change against the next-older compared year. Small bases make big
 * percentages out of nothing, so below `minBase` it's shown muted.
 */
export function Growth({
  current,
  previous,
  minBase = MIN_GROWTH_BASE,
}: {
  current: number;
  previous: number;
  /** Below this `previous`, the change is shown muted. */
  minBase?: number;
}) {
  if (previous <= 0) return null;
  const change = (current - previous) / previous;
  const rounded = Math.round(change * 100);
  const Icon = rounded > 0 ? LuArrowUp : rounded < 0 ? LuArrowDown : LuMinus;
  const color =
    previous < minBase || rounded === 0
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
      {percentFormat.format(Math.abs(change))}
    </HStack>
  );
}
