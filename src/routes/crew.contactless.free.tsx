import {
  Badge,
  Box,
  Button,
  Container,
  Heading,
  HStack,
  IconButton,
  Stack,
  Table,
  Text,
} from '@chakra-ui/react';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {createFileRoute} from '@tanstack/react-router';
import {createServerFn} from '@tanstack/react-start';
import {Suspense, useMemo, useState, type ReactNode} from 'react';
import type {IconType} from 'react-icons';
import {FaApple, FaGoogle} from 'react-icons/fa6';
import {LuIdCard} from 'react-icons/lu';
import {z} from 'zod';
import {crewAuth, crewViewerAuth} from '../server/crewAuth';
import {suspendCardsFromDashboard} from '../server/slack/crewCardLost';
import {
  crewCardOrders,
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
  eventYear,
  pendingEventIds,
  salesFilterSchema,
  validateSalesSearch,
  type SalesFilter,
} from '../utils/salesFilter';
import {formatLastValidDay} from '../utils/cardUtils';
import {locale, timeZone} from '../utils/dateUtils';
import {seo} from '../utils/seo';
import {Avatar} from '../components/chakra-snippets/avatar';
import {
  MenuContent,
  MenuItem,
  MenuRoot,
  MenuSeparator,
  MenuTrigger,
} from '../components/chakra-snippets/menu';
import {
  DialogBody,
  DialogCloseTrigger,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogRoot,
  DialogTitle,
} from '../components/chakra-snippets/dialog';
import {toaster} from '../components/chakra-snippets/toaster';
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
import {errorToast} from '../components/toast';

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

/**
 * Suspends a crew card as lost, or with `allOfHolder` all of its holder's
 * live cards: the same as "Deaktivieren" in #crewcards, posting who did it
 * there (`suspendCardsFromDashboard`). Returns how many cards it suspended
 * (none if they weren't live anymore).
 */
const suspendCrewCard = createServerFn({method: 'POST'})
  .middleware([crewViewerAuth])
  .validator(z.object({cardId: z.string(), allOfHolder: z.boolean()}))
  .handler(({data, context}) =>
    suspendCardsFromDashboard({userId: context.viewer.id, ...data}),
  );

/**
 * A crew card holder's orders in the picked festivals, the ones the people
 * table counts (see `crewCardOrders`).
 */
const getCrewCardOrders = createServerFn()
  .middleware([crewAuth])
  .validator(salesFilterSchema.extend({holderId: z.string()}))
  .handler(async ({data: {holderId, ...filter}}) => {
    const w = await festivalWindows(filter);
    return w ? crewCardOrders(w, holderId) : [];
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
            <PeopleSection
              people={data.people}
              filter={data.filter}
              events={selected}
            />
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
  cell: (p: PersonUsage, actions: PersonActions) => ReactNode;
}[] = [
  {
    key: 'name',
    label: 'Person',
    sort: (p) => p.name,
    // Someone who ordered opens their orders.
    cell: (p, {showOrders}) => (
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
        {p.orders > 0 ? (
          <Button
            variant="plain"
            size="sm"
            h="auto"
            p="0"
            fontWeight="inherit"
            color="inherit"
            textDecoration="underline dotted"
            textUnderlineOffset="3px"
            _hover={{textDecorationStyle: 'solid'}}
            onClick={() => showOrders(p)}
          >
            {p.name}
          </Button>
        ) : (
          p.name
        )}
        {p.privileged && (
          <Badge size="sm" colorPalette="purple">
            Bonbude
          </Badge>
        )}
      </HStack>
    ),
  },
  {
    key: 'cards',
    label: 'Typ',
    // By how well their cards still work, then by type.
    sort: (p) => `${STATUSES[personStatus(p)].rank} ${cardTypes(p)}`,
    // An active card's icon opens its menu (see `CardMenu`).
    cell: (p, {suspend: onSuspend}) => (
      <HStack gap="1.5">
        {cardsOf(p).map((card) => {
          const {type, label, Icon, status} = card;
          if (suspendable(card)) {
            return (
              <CardMenu
                key={type}
                person={p}
                card={card}
                onSuspend={onSuspend}
              />
            );
          }
          // Expired or suspended: struck through in red, which one says the
          // tooltip.
          const text = `${label} ${STATUSES[status].label}`;
          return (
            <Tooltip key={type} content={text} openOnTap>
              <Box
                as="span"
                display="inline-flex"
                position="relative"
                color={STATUSES[status].color}
                _after={{
                  content: '""',
                  position: 'absolute',
                  insetInline: '-1px',
                  top: '50%',
                  h: '1.5px',
                  bg: 'fg.error',
                  transform: 'rotate(-45deg)',
                }}
              >
                <Icon aria-label={text} />
              </Box>
            </Tooltip>
          );
        })}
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

type CardStatus = PersonUsage['cards'][number]['status'];

/** How each card status reads, sorts and is colored. */
const STATUSES: Record<
  CardStatus,
  {label: string; rank: number; color: string}
> = {
  active: {label: 'aktiv', rank: 0, color: 'fg.muted'},
  expired: {label: 'abgelaufen', rank: 1, color: 'fg.subtle'},
  suspended: {label: 'gesperrt', rank: 2, color: 'fg.subtle'},
};

/** The card types in the order they're listed, chip first. */
const CARD_TYPES: {type: CrewCardType; label: string; Icon: IconType}[] = [
  {type: 'PHYSICAL', label: 'Chip', Icon: LuIdCard},
  {type: 'APPLE_WALLET', label: 'Apple Wallet', Icon: FaApple},
  {type: 'GOOGLE_WALLET', label: 'Google Wallet', Icon: FaGoogle},
];

/** A person's card types in `CARD_TYPES` order, each with its status. */
const cardsOf = (p: PersonUsage) =>
  CARD_TYPES.flatMap((t) => {
    const card = p.cards.find((c) => c.type === t.type);
    return card ? [{...card, ...t}] : [];
  });

type Card = ReturnType<typeof cardsOf>[number];

/**
 * Whether a card can be suspended here: only active ones, an expired one
 * doesn't work at the tills anyway.
 */
const suspendable = (c: Card) => c.status === 'active' && c.liveCardId != null;

/** A person's best card status: active if any card type still is. */
const personStatus = (p: PersonUsage) =>
  p.cards.reduce<CardStatus>(
    (best, c) =>
      STATUSES[c.status].rank < STATUSES[best].rank ? c.status : best,
    'suspended',
  );

/**
 * A person's card types as text, for sorting and the export, the ones not
 * active with their status: "Chip gesperrt, Apple Wallet".
 */
const cardTypes = (p: PersonUsage) =>
  cardsOf(p)
    .map((c) =>
      c.status === 'active'
        ? c.label
        : `${c.label} ${STATUSES[c.status].label}`,
    )
    .join(', ');

/**
 * Every crew card holder, each card type marked if it's expired or
 * suspended, with their usage over the picked festivals and all their
 * cards; people who didn't order show zeros. Most used first, or by the column
 * clicked: numbers biggest first, text A–Z, again reversed, then back.
 */
function PeopleSection({
  people,
  filter,
  events,
}: {
  people: PersonUsage[];
  /** The filter `people` is for, so their orders match. */
  filter: SalesFilter;
  events: SalesEvent[];
}) {
  // The person and which of their cards to suspend, while asking.
  const [suspending, setSuspending] = useState<Suspension | null>(null);
  // The person whose orders are open.
  const [ordersOf, setOrdersOf] = useState<PersonUsage | null>(null);
  const actions: PersonActions = {
    suspend: setSuspending,
    showOrders: setOrdersOf,
  };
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
            Bonbude: p.privileged ? 'ja' : 'nein',
            Typ: cardTypes(p),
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
                      {c.cell(person, actions)}
                    </Table.Cell>
                  ))}
                </Table.Row>
              ))}
            </Table.Body>
          </Table.Root>
        </Table.ScrollArea>
      )}
      {suspending && (
        <SuspendDialog
          suspension={suspending}
          onClose={() => setSuspending(null)}
        />
      )}
      {ordersOf && (
        <OrdersDialog
          person={ordersOf}
          filter={filter}
          events={events}
          onClose={() => setOrdersOf(null)}
        />
      )}
    </Stack>
  );
}

/** What a people table cell can start. */
type PersonActions = {
  suspend: (s: Suspension) => void;
  showOrders: (p: PersonUsage) => void;
};

/**
 * The card picked to suspend, and whose it is; with `allOfHolder` all of
 * their active cards (with at most one unsuspended card per type, "all of
 * the holder's" is just the active ones).
 */
type Suspension = {person: PersonUsage; card: Card; allOfHolder: boolean};

/**
 * An active card's icon as a menu: until when it's valid, and to suspend it
 * or, if the person has more than one active card, all of them.
 */
function CardMenu({
  person,
  card,
  onSuspend,
}: {
  person: PersonUsage;
  card: Card;
  onSuspend: (s: Suspension) => void;
}) {
  const {label, Icon, status, liveValidUntil} = card;
  const active = cardsOf(person).filter(suspendable);
  return (
    <MenuRoot>
      <MenuTrigger asChild>
        <IconButton
          variant="ghost"
          size="2xs"
          minW="auto"
          h="auto"
          p="0.5"
          mx="-0.5"
          color={STATUSES[status].color}
          aria-label={`${label} von ${person.name}`}
        >
          <Icon />
        </IconButton>
      </MenuTrigger>
      <MenuContent>
        {liveValidUntil && (
          <>
            <MenuItem value="valid" disabled>
              {label} gültig bis {formatLastValidDay(liveValidUntil)}
            </MenuItem>
            <MenuSeparator />
          </>
        )}
        <MenuItem
          value="suspend"
          color="fg.error"
          onClick={() => onSuspend({person, card, allOfHolder: false})}
        >
          {label} deaktivieren
        </MenuItem>
        {active.length > 1 && (
          <MenuItem
            value="suspend-all"
            color="fg.error"
            onClick={() => onSuspend({person, card, allOfHolder: true})}
          >
            Alle CrewCards deaktivieren
          </MenuItem>
        )}
      </MenuContent>
    </MenuRoot>
  );
}

/**
 * Asks before suspending, as the #crewcards modal does: it can't be undone.
 * Reloads the stats after, so the card shows as suspended.
 */
function SuspendDialog({
  suspension: {person, card, allOfHolder},
  onClose,
}: {
  suspension: Suspension;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const what = allOfHolder
    ? cardsOf(person)
        .filter(suspendable)
        .map((c) => c.label)
        .join(' und ')
    : card.label;
  const suspend = useMutation({
    mutationFn: () =>
      suspendCrewCard({data: {cardId: card.liveCardId!, allOfHolder}}),
    onSuccess: async (count) => {
      onClose();
      toaster.create(
        count > 0
          ? {type: 'success', title: `${what} von ${person.name} deaktiviert`}
          : {type: 'info', title: 'Diese CrewCard war schon deaktiviert'},
      );
      await queryClient.invalidateQueries({queryKey: ['freeStats']});
    },
    onError: errorToast('CrewCard konnte nicht deaktiviert werden'),
  });

  return (
    <DialogRoot
      open
      onOpenChange={(e) => !e.open && !suspend.isPending && onClose()}
      placement="center"
      role="alertdialog"
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>CrewCard deaktivieren?</DialogTitle>
        </DialogHeader>
        <DialogCloseTrigger disabled={suspend.isPending} />
        <DialogBody>
          <Text>
            {what} von <b>{person.name}</b> deaktivieren? Deaktivierte CrewCards
            funktionieren an den Kassen nicht mehr, ein Wallet-Pass wird auf dem
            Handy ungültig. Das lässt sich nicht rückgängig machen.
          </Text>
        </DialogBody>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={onClose}
            disabled={suspend.isPending}
          >
            Abbrechen
          </Button>
          <Button
            colorPalette="red"
            loading={suspend.isPending}
            onClick={() => suspend.mutate()}
          >
            Deaktivieren
          </Button>
        </DialogFooter>
      </DialogContent>
    </DialogRoot>
  );
}

/** An order's time: "Sa. 12. Juli, 18:34". */
const orderTime = (at: Date) =>
  new Date(at).toLocaleString(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
  });

/**
 * A person's orders in the picked festivals, newest first: when, at which
 * Bude, what and its list price. With several festivals, grouped by year.
 */
function OrdersDialog({
  person,
  filter,
  events,
  onClose,
}: {
  person: PersonUsage;
  filter: SalesFilter;
  events: SalesEvent[];
  onClose: () => void;
}) {
  const {data: orders} = useQuery({
    queryKey: ['crewCardOrders', filter, person.id],
    queryFn: () => getCrewCardOrders({data: {...filter, holderId: person.id}}),
  });
  const groups = useMemo(
    () =>
      events.flatMap((e) => {
        const ofEvent = (orders ?? []).filter((o) => o.eventId === e.id);
        return ofEvent.length > 0 ? [{event: e, orders: ofEvent}] : [];
      }),
    [orders, events],
  );

  return (
    <DialogRoot
      open
      onOpenChange={(e) => !e.open && onClose()}
      // Fullscreen on phones, where a long list needs all the room.
      placement={{base: 'top', md: 'center'}}
      size={{base: 'full', md: 'lg'}}
      scrollBehavior="inside"
    >
      <DialogContent
        // Undoes what `full` sets that `lg` doesn't reset, so from md up
        // it's a normal dialog: as tall as its list, rounded, with margins.
        minH={{md: 'auto'}}
        borderRadius={{md: 'l3'}}
        css={{'--dialog-margin': {md: 'var(--dialog-base-margin)'}}}
      >
        <DialogHeader>
          <DialogTitle>Bestellungen von {person.name}</DialogTitle>
        </DialogHeader>
        <DialogCloseTrigger />
        <DialogBody>
          {!orders ? (
            <Loading />
          ) : orders.length === 0 ? (
            <Text color="fg.muted">Keine Bestellungen</Text>
          ) : (
            <Stack gap="6">
              {groups.map(({event, orders}) => (
                <Stack key={event.id} gap="2">
                  {groups.length > 1 && (
                    <Heading size="sm">{eventYear(event.start)}</Heading>
                  )}
                  <Table.Root size="sm">
                    <Table.Body>
                      {orders.map((o) => (
                        <Table.Row key={o.id}>
                          <Table.Cell
                            color="fg.muted"
                            whiteSpace="nowrap"
                            verticalAlign="top"
                          >
                            {orderTime(o.createdAt)}
                          </Table.Cell>
                          <Table.Cell verticalAlign="top">
                            {o.bude && (
                              <Text color="fg.muted" fontSize="xs">
                                {o.emoji} {o.bude}
                              </Text>
                            )}
                            {o.items
                              .map((i) => `${i.amount}× ${i.name}`)
                              .join(', ')}
                          </Table.Cell>
                          <Table.Cell
                            textAlign="end"
                            whiteSpace="nowrap"
                            verticalAlign="top"
                          >
                            {formatCents(
                              o.items.reduce((sum, i) => sum + i.value, 0),
                            )}
                          </Table.Cell>
                        </Table.Row>
                      ))}
                    </Table.Body>
                  </Table.Root>
                </Stack>
              ))}
            </Stack>
          )}
        </DialogBody>
      </DialogContent>
    </DialogRoot>
  );
}
