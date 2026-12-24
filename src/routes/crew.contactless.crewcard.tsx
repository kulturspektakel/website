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
import {crewAuth} from '../server/crewAuth';
import {
  crewCardOrdersPerHour,
  crewCardsPerEvent,
  crewCardUsage,
} from '../server/crewCardStats.server';
import {festivalWindows} from '../server/salesWindows.server';
import {formatCents} from '../utils/currency';
import {
  pendingEventIds,
  salesFilterSchema,
  validateSalesSearch,
  type SalesFilter,
} from '../utils/salesFilter';
import type {CrewCardType} from '../utils/enums';
import {seo} from '../utils/seo';
import {Avatar} from '../components/chakra-snippets/avatar';
import {Tooltip} from '../components/chakra-snippets/tooltip';
import {LuNfc, LuWallet} from 'react-icons/lu';
import type {IconType} from 'react-icons';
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
import {numberFormat, SortHeader} from '../components/produkte/SalesTable';
import {
  hourlyExport,
  SectionHeading,
} from '../components/produkte/SectionHeading';

/**
 * Per festival, what the crew cards were used for (`perEvent`), orders per
 * festival hour (`hourly`), and every crew card holder with their usage over
 * them all (`people`).
 * Carries the `filter` it's for (see `pendingEventIds`).
 */
const getCrewCardStats = createServerFn()
  .middleware([crewAuth])
  .validator(salesFilterSchema)
  .handler(async ({data}) => {
    const w = await festivalWindows(data);
    if (!w) return {filter: data, perEvent: [], hourly: [], people: []};
    const [perEvent, hourly, people] = await Promise.all([
      crewCardsPerEvent(w),
      crewCardOrdersPerHour(w),
      crewCardUsage(w),
    ]);
    return {filter: data, perEvent, hourly, people};
  });

type CrewCardStats = Awaited<
  ReturnType<typeof getCrewCardStats>
>['perEvent'][number];

const NO_STATS: CrewCardStats = {
  eventId: '',
  orders: 0,
  units: 0,
  value: 0,
  people: 0,
  cards: 0,
  walletCards: 0,
  notForMe: 0,
};

const STATS_ROWS: MetricRow<CrewCardStats>[] = [
  {
    label: 'Bestellungen',
    description: 'Mit einer Crew-Karte bezahlt',
    value: (s) => s.orders,
  },
  {
    label: 'Produkte',
    description: 'Stück in diesen Bestellungen',
    value: (s) => s.units,
  },
  {
    label: 'Warenwert',
    description: 'Die Produkte zum Listenpreis',
    value: (s) => s.value,
    format: formatCents,
    exportValue: (n) => n / 100,
  },
  {
    label: 'Personen',
    description:
      'Mit einer Crew-Karte bestellt; Chip und Wallet einer Person zählen einmal',
    value: (s) => s.people,
    note: (s) =>
      `${numberFormat.format(s.cards)} Karten, ${numberFormat.format(s.walletCards)} Wallet`,
  },
  {
    label: 'Ø pro Person',
    description: 'Warenwert pro Person, die bestellt hat',
    value: (s) => (s.people > 0 ? s.value / s.people : 0),
    format: formatCents,
    exportValue: (n) => n / 100,
  },
  {
    label: 'Nicht für mich',
    description: 'Bestellungen, die als für jemand anderen markiert wurden',
    value: (s) => s.notForMe,
  },
];

export const Route = createFileRoute('/crew/contactless/crewcard')({
  validateSearch: validateSalesSearch,
  component: CrewCardDashboard,
  head: () => seo({title: 'Crew-Karten'}),
});

function CrewCardDashboard() {
  const salesFilter = useSalesFilter();
  const {events, selected, filter} = salesFilter;

  const {data} = useQuery({
    queryKey: ['crewCardStats', filter],
    queryFn: () => getCrewCardStats({data: filter!}),
    enabled: filter != null,
    // Keep the stats up while a new filter loads instead of flashing a spinner.
    placeholderData: keepPreviousData,
  });
  const stats = useMemo(
    () => new Map(data?.perEvent.map((s) => [s.eventId, s])),
    [data],
  );
  const pending = useMemo(
    () => (filter && data ? pendingEventIds(filter, data.filter) : undefined),
    [filter, data],
  );

  return (
    <Container maxW="2xl" py="6">
      <Stack gap="8">
        <Stack gap="4">
          <Heading size="2xl">Crew-Karten</Heading>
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
                title="Nutzung"
                getRows={() =>
                  metricsExport(STATS_ROWS, stats, NO_STATS, selected, 'Posten')
                }
              />
              <MetricsTable
                title="Nutzung"
                rows={STATS_ROWS}
                values={stats}
                empty={NO_STATS}
                events={selected}
                pending={pending}
              />
            </Stack>
            <OrdersPerHour
              rows={data.hourly}
              events={selected}
              filter={filter}
            />
            <PeopleSection people={data.people} />
          </>
        )}
      </Stack>
    </Container>
  );
}

/**
 * Crew card orders per festival hour: bars for one festival, a line each for
 * several. Like the sales chart, the axis is the hours anyone ordered in, and
 * a festival's quiet hour within its window is a zero.
 */
function OrdersPerHour({
  rows,
  events,
  filter,
}: {
  rows: {eventId: string; hour: number; orders: number}[];
  events: SalesEvent[];
  filter: SalesFilter;
}) {
  const data = useMemo(
    () =>
      hourlyPoints(
        hourlyAxis(rows, events, filter, (eventId) => [eventId]),
        (p, r) => {
          p[r.eventId] = r.orders;
        },
      ),
    [rows, events, filter],
  );
  const series = useMemo(() => yearSeries(events), [events]);

  return (
    <Stack gap="3">
      <SectionHeading
        title="Bestellungen pro Stunde"
        getRows={() => hourlyExport(data, series)}
      />
      {data.length > 0 && (
        <Suspense fallback={<Loading />}>
          <HourlySalesChart
            data={data}
            series={series}
            variant={events.length === 1 ? 'split' : 'compare'}
          />
        </Suspense>
      )}
    </Stack>
  );
}

type PersonUsage = Awaited<
  ReturnType<typeof getCrewCardStats>
>['people'][number];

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
    label: 'Karten',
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
  {type: 'PHYSICAL', label: 'Chip', Icon: LuNfc},
  {type: 'APPLE_WALLET', label: 'Wallet', Icon: LuWallet},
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
        title="Personen"
        getRows={() =>
          sorted.map((p) => ({
            Person: p.name,
            Slack: p.slack ? 'ja' : 'nein',
            Karten: cardTypes(p),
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
