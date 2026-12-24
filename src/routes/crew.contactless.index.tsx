import {createFileRoute, Link as RouterLink} from '@tanstack/react-router';
import {Container, Heading, Link, Stack, Text} from '@chakra-ui/react';
import {keepPreviousData, useQuery} from '@tanstack/react-query';
import {createServerFn} from '@tanstack/react-start';
import {useMemo, useState} from 'react';
import {crewAuth} from '../server/crewAuth';
import {
  budeSales,
  cardsPerEvent,
  cardsPerHour,
  type BudeSales,
} from '../server/contactlessStats.server';
import {festivalWindows} from '../server/salesWindows.server';
import {seo} from '../utils/seo';
import {
  SalesFilterBar,
  useSalesFilter,
  type SalesEvent,
} from '../components/produkte/SalesFilterBar';
import {Loading} from '../components/produkte/Loading';
import {
  pendingEventIds,
  salesFilterSchema,
  salesSearch,
  validateSalesSearch,
  type SalesFilter,
} from '../utils/salesFilter';
import {SalesTable, salesTableExport} from '../components/produkte/SalesTable';
import {SectionHeading} from '../components/produkte/SectionHeading';
import {CardsPerHour} from '../components/produkte/CardsPerHour';
import {
  MoneyFlowTable,
  moneyFlowExport,
} from '../components/produkte/MoneyFlowTable';

/**
 * Everything the page shows for a filter, in one call so auth and the
 * festival windows are looked up once: per festival and bude what it sold
 * (`buden`), and the cards' numbers (`perEvent`, `hourly`). Carries the
 * `filter` it's for, so the page can tell which festivals placeholder data
 * from a previous filter doesn't cover (see `pendingEventIds`).
 */
const getContactlessStats = createServerFn()
  .middleware([crewAuth])
  .validator(salesFilterSchema)
  .handler(async ({data}) => {
    const w = await festivalWindows(data);
    if (!w) return {filter: data, buden: [], perEvent: [], hourly: []};
    const [buden, perEvent, hourly] = await Promise.all([
      budeSales(w),
      cardsPerEvent(w),
      cardsPerHour(w),
    ]);
    return {filter: data, buden, perEvent, hourly};
  });

export const Route = createFileRoute('/crew/contactless/')({
  validateSearch: validateSalesSearch,
  component: ContactlessDashboard,
  head: () => seo({title: 'Contactless'}),
});

function ContactlessDashboard() {
  const salesFilter = useSalesFilter();
  const {events, selected, filter} = salesFilter;

  const {data} = useQuery({
    queryKey: ['contactlessStats', filter],
    queryFn: () => getContactlessStats({data: filter!}),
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
          <Heading size="2xl">Contactless</Heading>
          {events?.length === 0 ? (
            <Text color="fg.muted">Keine Veranstaltungen</Text>
          ) : !events || !filter ? (
            <Loading />
          ) : (
            <SalesFilterBar {...salesFilter} events={events} />
          )}
        </Stack>
        {/* One query, so the sections show at once rather than pushing each
            other down as they load. */}
        {filter && !data && <Loading />}
        {filter && data && (
          <>
            <CardsPerHour
              rows={data.hourly}
              totals={stats}
              events={selected}
              filter={filter}
            />
            <Stack gap="3">
              <SectionHeading
                title="Geldfluss"
                getRows={() => moneyFlowExport(stats, selected)}
              />
              <MoneyFlowTable
                flows={stats}
                events={selected}
                pending={pending}
              />
            </Stack>
            <BudenSection
              rows={data.buden}
              filter={filter}
              events={selected}
              pending={pending}
            />
          </>
        )}
      </Stack>
    </Container>
  );
}

/**
 * What each Bude took in. Its own component so ticking a Bude only re-renders
 * this section, not the chart and money table above.
 */
function BudenSection({
  rows,
  filter,
  events,
  pending,
}: {
  rows: BudeSales;
  /** Passed on to a Bude's statistics, so it opens on the same festivals. */
  filter: SalesFilter;
  events: SalesEvent[];
  pending?: ReadonlySet<string>;
}) {
  // Buden unticked in the table, left out of its sum.
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());

  return (
    <Stack gap="3">
      <SectionHeading
        title="Buden"
        getRows={() =>
          salesTableExport(rows, 'Bude', events, excluded, 'revenue')
        }
      />
      {!rows.length ? (
        <Text color="fg.muted">Keine Verkäufe</Text>
      ) : (
        <SalesTable
          rows={rows}
          itemLabel="Bude"
          events={events}
          excluded={excluded}
          onExcludedChange={setExcluded}
          pending={pending}
          measure="revenue"
          renderLabel={(item) =>
            // Items without a bude (it was deleted) have no statistics.
            item.key ? (
              <Link asChild>
                <RouterLink
                  to="/crew/contactless/lists/$listId/stats"
                  params={{listId: item.key}}
                  search={salesSearch(filter)}
                >
                  {item.label}
                </RouterLink>
              </Link>
            ) : (
              item.label
            )
          }
        />
      )}
    </Stack>
  );
}
