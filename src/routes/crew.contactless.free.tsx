import {
  Box,
  Container,
  Heading,
  HStack,
  Stack,
  Table,
  Text,
} from '@chakra-ui/react';
import {keepPreviousData, useQuery} from '@tanstack/react-query';
import {createFileRoute} from '@tanstack/react-router';
import {createServerFn} from '@tanstack/react-start';
import {Suspense, useMemo, useState, type ReactNode} from 'react';
import type {IconType} from 'react-icons';
import {FaApple} from 'react-icons/fa6';
import {LuIdCard} from 'react-icons/lu';
import {crewAuth} from '../server/crewAuth';
import {
  crewCardsPerEvent,
  crewCardUsage,
  freeByKind,
  freeOrdersPerHour,
  valuePerEvent,
} from '../server/freeOrderStats.server';
import {festivalWindows} from '../server/salesWindows.server';
import {formatCents} from '../utils/currency';
import {OrderPayment, type CrewCardType} from '../utils/enums';
import {
  pendingEventIds,
  salesFilterSchema,
  validateSalesSearch,
  type SalesFilter,
} from '../utils/salesFilter';
import {seo} from '../utils/seo';
import {Avatar} from '../components/chakra-snippets/avatar';
import {Tooltip} from '../components/chakra-snippets/tooltip';
import type {HourlyPoint} from '../components/produkte/HourlySalesChart';
import {
  HourlySalesChart,
  hourlyAxis,
  hourlyPoints,
  yearSeries,
} from '../components/produkte/hourly';
import {Loading} from '../components/produkte/Loading';
import {
  MetricsTable,
  metricsExport,
  type MetricRow,
} from '../components/produkte/MetricsTable';
import {
  SalesFilterBar,
  useSalesFilter,
  type SalesEvent,
} from '../components/produkte/SalesFilterBar';
import {
  numberFormat,
  percentFormat,
  SalesTable,
  salesTableExport,
  SortHeader,
  type SalesTableRow,
} from '../components/produkte/SalesTable';
import {
  hourlyExport,
  SectionHeading,
} from '../components/produkte/SectionHeading';

/**
 * Everything given away for free in the picked festivals: per festival and
 * kind (`kinds`), the free and paid value to compare (`values`), who ordered
 * with crew cards (`crew`), free orders per hour and kind (`hourly`), and
 * every crew card holder with their usage over all festivals (`people`).
 * Carries the `filter` it's for (see `pendingEventIds`).
 */
const getFreeStats = createServerFn()
  .middleware([crewAuth])
  .validator(salesFilterSchema)
  .handler(async ({data}) => {
    const w = await festivalWindows(data);
    if (!w) {
      return {
        filter: data,
        kinds: [],
        values: [],
        crew: [],
        hourly: [],
        people: [],
      };
    }
    const [kinds, values, crew, hourly, people] = await Promise.all([
      freeByKind(w),
      valuePerEvent(w),
      crewCardsPerEvent(w),
      freeOrdersPerHour(w),
      crewCardUsage(w),
    ]);
    return {filter: data, kinds, values, crew, hourly, people};
  });

type FreeStats = Awaited<ReturnType<typeof getFreeStats>>;
type FreeKind = FreeStats['kinds'][number]['kind'];

/** The kinds of free orders, in the order they're listed and stacked. */
const KINDS: {kind: FreeKind; label: string; color: string}[] = [
  {kind: OrderPayment.FREE_CREW, label: 'Crew', color: 'blue.solid'},
  {kind: OrderPayment.FREE_BAND, label: 'Bands', color: 'orange.solid'},
  {kind: OrderPayment.VOUCHER, label: 'Gutscheine', color: 'teal.solid'},
];
const kindLabel = (kind: string) =>
  KINDS.find((k) => k.kind === kind)?.label ?? kind;

/** A festival's numbers besides the kinds: its share given away, and crew. */
type Figures = {
  free: number;
  paid: number;
  people: number;
  cards: number;
  walletCards: number;
};

const NO_FIGURES: Figures = {
  free: 0,
  paid: 0,
  people: 0,
  cards: 0,
  walletCards: 0,
};

const FIGURE_ROWS: MetricRow<Figures>[] = [
  {
    label: 'Kostenlos-Anteil',
    description: 'Anteil am gesamten Warenwert',
    value: (f) => (f.free + f.paid > 0 ? f.free / (f.free + f.paid) : 0),
    format: (n) => percentFormat.format(n),
  },
  {
    label: 'CrewCards',
    description: 'Anzahl Personen mit CrewCard',
    value: (f) => f.people,
    note: (f) =>
      `${numberFormat.format(f.cards - f.walletCards)} Chips, ${numberFormat.format(f.walletCards)} Wallet`,
  },
];

export const Route = createFileRoute('/crew/contactless/free')({
  validateSearch: validateSalesSearch,
  component: FreeDashboard,
  head: () => seo({title: 'Kostenlos'}),
});

function FreeDashboard() {
  const salesFilter = useSalesFilter();
  const {events, selected, filter} = salesFilter;
  // Kinds unticked in the table, left out of its sum and the chart.
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());

  const {data} = useQuery({
    queryKey: ['freeStats', filter],
    queryFn: () => getFreeStats({data: filter!}),
    enabled: filter != null,
    // Keep the stats up while a new filter loads instead of flashing a spinner.
    placeholderData: keepPreviousData,
  });
  // The kinds as the table's rows: everything in them is free.
  const kindRows = useMemo<SalesTableRow[]>(
    () =>
      (data?.kinds ?? []).map((k) => ({
        eventId: k.eventId,
        key: k.kind,
        label: kindLabel(k.kind),
        units: k.units,
        free: k.units,
        freeValue: k.value,
        orders: k.orders,
      })),
    [data],
  );
  const figures = useMemo(() => {
    const byEvent = new Map<string, Figures>();
    const of = (eventId: string) => {
      let f = byEvent.get(eventId);
      if (!f) byEvent.set(eventId, (f = {...NO_FIGURES}));
      return f;
    };
    for (const v of data?.values ?? []) {
      Object.assign(of(v.eventId), {free: v.free, paid: v.paid});
    }
    for (const c of data?.crew ?? []) Object.assign(of(c.eventId), c);
    return byEvent;
  }, [data]);
  const pending = useMemo(
    () => (filter && data ? pendingEventIds(filter, data.filter) : undefined),
    [filter, data],
  );

  return (
    <Container maxW="2xl" py="6">
      <Stack gap="8">
        <Stack gap="4">
          <Heading size="2xl">Kostenlos</Heading>
          {events?.length === 0 ? (
            <Text color="fg.muted">Keine Veranstaltungen</Text>
          ) : !events || !filter ? (
            <Loading />
          ) : (
            <SalesFilterBar {...salesFilter} events={events} />
          )}
        </Stack>
        {filter && !data && <Loading />}
        {filter && data && (
          <>
            <Stack gap="3">
              <SectionHeading
                title="Arten"
                getRows={() =>
                  salesTableExport(kindRows, 'Art', selected, excluded, 'free')
                }
              />
              {kindRows.length === 0 ? (
                <Text color="fg.muted">Nichts kostenlos ausgegeben</Text>
              ) : (
                <SalesTable
                  rows={kindRows}
                  itemLabel="Art"
                  events={selected}
                  excluded={excluded}
                  onExcludedChange={setExcluded}
                  pending={pending}
                  measure="free"
                />
              )}
            </Stack>
            <FreePerHour
              rows={data.hourly}
              events={selected}
              filter={filter}
              excluded={excluded}
            />
            <Stack gap="3">
              <SectionHeading
                title="Kennzahlen"
                getRows={() =>
                  metricsExport(
                    FIGURE_ROWS,
                    figures,
                    NO_FIGURES,
                    selected,
                    'Posten',
                  )
                }
              />
              <MetricsTable
                title="Kennzahlen"
                rows={FIGURE_ROWS}
                values={figures}
                empty={NO_FIGURES}
                events={selected}
                pending={pending}
              />
            </Stack>
            <PeopleSection people={data.people} />
          </>
        )}
      </Stack>
    </Container>
  );
}

/**
 * Free orders per festival hour, for the ticked kinds: for one festival, bars
 * stacked by kind; for several, a line each. Like the sales chart, the axis
 * is the hours anything was given away in, and a festival's quiet hour within
 * its window is a zero.
 */
function FreePerHour({
  rows,
  events,
  filter,
  excluded,
}: {
  rows: FreeStats['hourly'];
  events: SalesEvent[];
  filter: SalesFilter;
  excluded: ReadonlySet<string>;
}) {
  const single = events.length === 1;
  // The axis doesn't depend on what's ticked, so ticking only re-sums below.
  const axis = useMemo(
    () =>
      hourlyAxis(rows, events, filter, (eventId) =>
        single ? KINDS.map((k) => k.kind) : [eventId],
      ),
    [rows, events, filter, single],
  );
  const data = useMemo(
    () =>
      hourlyPoints(axis, (p: HourlyPoint, r) => {
        if (excluded.has(r.kind)) return;
        const key = single ? r.kind : r.eventId;
        p[key] = Number(p[key] ?? 0) + r.orders;
      }),
    [axis, excluded, single],
  );
  const series = useMemo(
    () =>
      single
        ? KINDS.filter((k) => !excluded.has(k.kind)).map((k) => ({
            name: k.kind,
            label: k.label,
            color: k.color,
          }))
        : yearSeries(events),
    [single, excluded, events],
  );

  return (
    <Stack gap="3">
      <SectionHeading
        title="Bestellungen pro Stunde"
        getRows={() => hourlyExport(data, series)}
      />
      {data.length > 0 && series.length > 0 && (
        <Suspense fallback={<Loading />}>
          <HourlySalesChart
            data={data}
            series={series}
            variant={single ? 'split' : 'compare'}
          />
        </Suspense>
      )}
    </Stack>
  );
}

type PersonUsage = FreeStats['people'][number];

/** The people table's columns, each with what it sorts by. */
const PEOPLE_COLUMNS: {
  key: string;
  label: string;
  end?: boolean;
  sort: (p: PersonUsage) => number | string;
  cell: (p: PersonUsage) => ReactNode;
}[] = [
  {
    key: 'name',
    label: 'Person',
    sort: (p) => p.name,
    cell: (p) => (
      <HStack gap="2">
        {/* Slack users with their picture; the others get its room, so the
            names line up. */}
        {p.slack ? (
          <Avatar
            name={p.name}
            src={p.profilePicture ?? undefined}
            size="2xs"
            // Not lazy: the avatar keeps its image `hidden` until it has
            // loaded, and browsers never fetch a hidden lazy image.
          />
        ) : (
          <Box w="6" flexShrink="0" />
        )}
        {p.name}
        {!p.live && (
          <Text as="span" color="fg.muted" fontSize="xs">
            gesperrt
          </Text>
        )}
      </HStack>
    ),
  },
  {
    key: 'cards',
    label: 'Typ',
    sort: (p) => cardTypes(p),
    cell: (p) => (
      <HStack gap="1.5" color="fg.muted">
        {CARD_TYPES.filter((t) => p.cardTypes.includes(t.type)).map(
          ({type, label, Icon}) => (
            <Tooltip key={type} content={label} openOnTap>
              <Box as="span" display="inline-flex">
                <Icon aria-label={label} />
              </Box>
            </Tooltip>
          ),
        )}
      </HStack>
    ),
  },
  {
    key: 'orders',
    label: 'Bestellungen',
    end: true,
    sort: (p) => p.orders,
    cell: (p) => numberFormat.format(p.orders),
  },
  {
    key: 'units',
    label: 'Produkte',
    end: true,
    sort: (p) => p.units,
    cell: (p) => numberFormat.format(p.units),
  },
  {
    key: 'value',
    label: 'Warenwert',
    end: true,
    sort: (p) => p.value,
    cell: (p) => formatCents(p.value),
  },
];

/** The card types in the order they're listed, chip first. */
const CARD_TYPES: {type: CrewCardType; label: string; Icon: IconType}[] = [
  {type: 'PHYSICAL', label: 'Chip', Icon: LuIdCard},
  {type: 'APPLE_WALLET', label: 'Wallet', Icon: FaApple},
];

/** A person's card types as text, for sorting and the export: "Chip, Wallet". */
const cardTypes = (p: PersonUsage) =>
  CARD_TYPES.filter((t) => p.cardTypes.includes(t.type))
    .map((t) => t.label)
    .join(', ');

/**
 * Everyone with a live crew card, and everyone who ordered with one in the
 * picked festivals, with their usage over all of them and all their cards;
 * people who didn't order show zeros. Most used first, or by the column
 * clicked: numbers biggest first, text A–Z, again reversed, then back.
 */
function PeopleSection({people}: {people: PersonUsage[]}) {
  const [sort, setSort] = useState<{key: string; desc: boolean} | null>(null);
  const sorted = useMemo(() => {
    const column = sort && PEOPLE_COLUMNS.find((c) => c.key === sort.key);
    if (!column) return people;
    const dir = sort.desc ? -1 : 1;
    return [...people].sort((a, b) => {
      const [x, y] = [column.sort(a), column.sort(b)];
      return (
        dir *
        (typeof x === 'string' ? x.localeCompare(String(y)) : x - Number(y))
      );
    });
  }, [people, sort]);
  const sortProps = (key: string, textual: boolean) => ({
    sorted:
      sort?.key === key
        ? sort.desc
          ? ('descending' as const)
          : ('ascending' as const)
        : undefined,
    onClick: () =>
      setSort((s) => {
        const firstDesc = !textual;
        if (s?.key !== key) return {key, desc: firstDesc};
        if (s.desc === firstDesc) return {key, desc: !firstDesc};
        return null;
      }),
  });

  return (
    <Stack gap="3">
      <SectionHeading
        title="CrewCards"
        getRows={() =>
          sorted.map((p) => ({
            Person: p.name,
            Slack: p.slack ? 'ja' : 'nein',
            Typ: cardTypes(p),
            Gesperrt: p.live ? 'nein' : 'ja',
            Bestellungen: p.orders,
            Produkte: p.units,
            Warenwert: p.value / 100,
          }))
        }
      />
      {people.length === 0 ? (
        <Text color="fg.muted">Keine Crew-Karten</Text>
      ) : (
        <Table.ScrollArea borderWidth="1px" borderRadius="md">
          <Table.Root size="sm">
            <Table.Header>
              <Table.Row>
                {PEOPLE_COLUMNS.map((c) => (
                  <SortHeader
                    key={c.key}
                    end={c.end}
                    {...sortProps(c.key, !c.end)}
                  >
                    {c.label}
                  </SortHeader>
                ))}
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {sorted.map((person) => (
                <Table.Row
                  key={person.id}
                  color={person.orders === 0 ? 'fg.muted' : undefined}
                >
                  {PEOPLE_COLUMNS.map((c) => (
                    <Table.Cell
                      key={c.key}
                      textAlign={c.end ? 'end' : undefined}
                    >
                      {c.cell(person)}
                    </Table.Cell>
                  ))}
                </Table.Row>
              ))}
            </Table.Body>
          </Table.Root>
        </Table.ScrollArea>
      )}
    </Stack>
  );
}
