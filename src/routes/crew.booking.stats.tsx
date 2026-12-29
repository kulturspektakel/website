import {
  Box,
  Button,
  Container,
  Heading,
  HStack,
  Stack,
  Text,
} from '@chakra-ui/react';
import {keepPreviousData, useQuery} from '@tanstack/react-query';
import {createFileRoute, useNavigate, useSearch} from '@tanstack/react-router';
import {createServerFn} from '@tanstack/react-start';
import {Suspense, useMemo} from 'react';
import {LuChevronDown} from 'react-icons/lu';
import {z} from 'zod';
import {crewAuth} from '../server/crewAuth';
import {
  applicationWeeks,
  bookingEvents,
  lineup,
  overview,
  raters,
  slices,
  type Dimension,
} from '../server/bookingStats.server';
import {
  APPLICANT_KINDS,
  DISTANCE_BOUNDS,
  HEARD_ABOUT_LABELS,
  PREVIOUSLY_PLAYED_LABELS,
  RATING_LABELS,
  REPERTOIRE_LABELS,
  type ApplicantKind,
} from '../utils/bookingLabels';
import {locale} from '../utils/dateUtils';
import {
  GENRE_CATEGORY_ICONS,
  GENRE_CATEGORY_LABELS,
} from '../utils/genreCategories';
import {seo} from '../utils/seo';
import type {HourlyPoint} from '../components/produkte/HourlySalesChart';
import {
  HourlySalesChart,
  StackedSharesChart,
  yearSeries,
} from '../components/produkte/hourly';
import {SharesHeatmap} from '../components/produkte/SharesHeatmap';
import type {
  ShareEvent,
  ShareRow,
  ShareScale,
} from '../components/produkte/shares';
import {SegmentedControl} from '../components/chakra-snippets/segmented-control';
import {Avatar} from '../components/chakra-snippets/avatar';
import {Loading} from '../components/produkte/Loading';
import {
  MetricsTable,
  metricsExport,
  type MetricRow,
} from '../components/produkte/MetricsTable';
import {EventPicker} from '../components/produkte/SalesFilterBar';
import {
  MenuContent,
  MenuRadioItem,
  MenuRadioItemGroup,
  MenuRoot,
  MenuTrigger,
} from '../components/chakra-snippets/menu';
import {numberFormat} from '../components/produkte/SalesTable';
import {
  hourlyExport,
  SectionHeading,
  type ExportRow,
} from '../components/produkte/SectionHeading';
import {eventYear, validateSalesSearch} from '../utils/salesFilter';

const KIND_VALUES = APPLICANT_KINDS.map((k) => k.value) as [
  ApplicantKind,
  ...ApplicantKind[],
];
/** The breakdown charts' bar lengths: shares compare years of any size. */
const SCALES: {value: ShareScale; label: string}[] = [
  {value: 'share', label: 'Relativ'},
  {value: 'count', label: 'Absolut'},
];

/** Without `?kind=`: bands, like the booking table. */
const DEFAULT_KIND: ApplicantKind = 'bands';

const listBookingEvents = createServerFn()
  .middleware([crewAuth])
  .handler(() => bookingEvents());

type BookingEvent = Awaited<ReturnType<typeof listBookingEvents>>[number];

/**
 * The picked festivals' applications: overall numbers (`overview`), sliced
 * by what the applicants said and how they were rated (`slices`), how they
 * came in week by week (`weeks`), and who rated them (`raters`), for the
 * applications of one `kind`. Carries the filter it's for, to tell what's
 * still loading.
 */
const getBookingStats = createServerFn()
  .middleware([crewAuth])
  .validator(
    z.object({
      eventIds: z.array(z.string()).min(1).max(20),
      kind: z.enum(KIND_VALUES),
    }),
  )
  .handler(async ({data}) => {
    const [o, acts, s, weeks, r] = await Promise.all([
      overview(data),
      lineup(data),
      slices(data),
      applicationWeeks(data),
      raters(data),
    ]);
    const actsByEvent = new Map(acts.map((l) => [l.eventId, l.acts]));
    return {
      ...data,
      overview: o.map((e) => ({...e, lineup: actsByEvent.get(e.eventId) ?? 0})),
      slices: s,
      weeks,
      raters: r,
    };
  });

type BookingStats = Awaited<ReturnType<typeof getBookingStats>>;
type SliceRow = BookingStats['slices'][Dimension][number];

/** How many festivals are compared before any are picked. */
const DEFAULT_EVENTS = 3;

const ratingFormat = new Intl.NumberFormat(locale, {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

type BookingSearch = {
  events?: string;
  kind?: ApplicantKind;
  scale?: 'count';
};

export const Route = createFileRoute('/crew/booking/stats')({
  // `?events=kult2027,kult2026&kind=djs`; without them, the latest few
  // festivals' bands.
  validateSearch: (search: Record<string, unknown>): BookingSearch => ({
    events: validateSalesSearch(search).events,
    kind: KIND_VALUES.find((k) => k === search.kind && k !== DEFAULT_KIND),
    // The charts show shares unless counts are asked for.
    scale: search.scale === 'count' ? 'count' : undefined,
  }),
  component: BookingStatsPage,
  head: () => seo({title: 'Booking-Statistik'}),
});

/**
 * The festivals to pick from, the picked ones and the kind of applications,
 * kept in the URL.
 */
function useBookingFilter() {
  const {data: events} = useQuery({
    queryKey: ['bookingEvents'],
    queryFn: () => listBookingEvents(),
  });
  const search = useSearch({from: '/crew/booking/stats'});
  const {events: param, kind = DEFAULT_KIND} = search;
  const scale: ShareScale = search.scale ?? 'share';
  const navigate = useNavigate({from: '/crew/booking/stats'});
  // Replaces the history entry, so back leaves the page rather than stepping
  // through every filter tried.
  const setSearch = (patch: BookingSearch) =>
    navigate({search: (prev) => ({...prev, ...patch}), replace: true});
  // Newest first, whatever order they were ticked in.
  const selected = useMemo(() => {
    if (!events) return [];
    const picked = param?.split(',') ?? [];
    const found = events.filter((e) => picked.includes(e.id));
    return found.length > 0 ? found : events.slice(0, DEFAULT_EVENTS);
  }, [events, param]);
  const eventIds = useMemo(() => selected.map((e) => e.id), [selected]);

  const onToggleEvent = (id: string) => {
    const next = eventIds.includes(id)
      ? eventIds.filter((i) => i !== id)
      : [...eventIds, id];
    // At least one festival stays picked.
    if (next.length > 0) setSearch({events: next.join(',')});
  };
  // The defaults stay out of the URL.
  const onKindChange = (next: ApplicantKind) =>
    setSearch({kind: next === DEFAULT_KIND ? undefined : next});
  const onScaleChange = (next: ShareScale) =>
    setSearch({scale: next === 'count' ? next : undefined});
  return {
    events,
    selected,
    eventIds,
    onToggleEvent,
    kind,
    onKindChange,
    scale,
    onScaleChange,
  };
}

function BookingStatsPage() {
  const {
    events,
    selected,
    eventIds,
    onToggleEvent,
    kind,
    onKindChange,
    scale,
    onScaleChange,
  } = useBookingFilter();
  const {data} = useQuery({
    queryKey: ['bookingStats', eventIds, kind],
    queryFn: () => getBookingStats({data: {eventIds, kind}}),
    enabled: eventIds.length > 0,
    // Keep the stats up while new festivals load instead of a spinner.
    placeholderData: keepPreviousData,
  });
  // Festivals the shown stats don't cover yet; all of them for a new kind.
  const pending = useMemo(
    () =>
      new Set(
        data
          ? eventIds.filter(
              (id) => data.kind !== kind || !data.eventIds.includes(id),
            )
          : [],
      ),
    [data, eventIds, kind],
  );

  return (
    <Container maxW="2xl" py="6">
      <Stack gap="8">
        <Stack gap="4">
          <Heading size="2xl">Booking-Statistik</Heading>
          {events?.length === 0 ? (
            <Text color="fg.muted">Keine Bewerbungen</Text>
          ) : !events ? (
            <Loading />
          ) : (
            <HStack gap="2" wrap="wrap">
              <EventPicker
                events={events}
                selected={selected}
                onToggleEvent={onToggleEvent}
              />
              <KindPicker kind={kind} onKindChange={onKindChange} />
              <SegmentedControl
                size="sm"
                aria-label="Diagramme"
                value={scale}
                onValueChange={(e) => onScaleChange(e.value as ShareScale)}
                items={SCALES}
              />
            </HStack>
          )}
        </Stack>
        {selected.length > 0 && !data && <Loading />}
        {selected.length > 0 && data && (
          <>
            <Overview
              data={data}
              kind={kind}
              scale={scale}
              events={selected}
              pending={pending}
            />
            <ApplicationsOverTime weeks={data.weeks} events={selected} />
            {SLICES.map((s) => (
              <SliceSection
                key={s.dimension}
                {...s}
                rows={data.slices[s.dimension]}
                scale={scale}
                events={selected}
                pending={pending}
              />
            ))}
            <RatersSection
              raters={data.raters}
              overview={data.overview}
              scale={scale}
              events={selected}
              pending={pending}
            />
          </>
        )}
      </Stack>
    </Container>
  );
}

type Figures = BookingStats['overview'][number];

const NO_FIGURES: Figures = {
  eventId: '',
  applications: 0,
  rating: null,
  booked: 0,
  djs: 0,
  medianDistance: null,
  artists: 0,
  nonMale: 0,
  sizedBands: 0,
  nonMaleBands: 0,
  lineup: 0,
};

const share = (part: number, whole: number) => (whole > 0 ? part / whole : 0);

/** The applications counted; for both kinds, with the DJs among them. */
const applicationsRow = (kind: ApplicantKind): MetricRow<Figures> => ({
  label: 'Bewerbungen',
  description: APPLICANT_KINDS.find((k) => k.value === kind)?.label,
  value: (f) => f.applications,
  note: kind === 'all' ? (f) => `${numberFormat.format(f.djs)} DJs` : undefined,
});

/**
 * A row for a part of a whole, by `scale`: its share, or its count. Without
 * a whole (e.g. no line-up yet) it doesn't apply: a dash.
 */
function partRow<T>(
  scale: ShareScale,
  {
    part,
    whole,
    ...row
  }: Omit<MetricRow<T>, 'value'> & {
    part: (v: T) => number;
    whole: (v: T) => number;
  },
): MetricRow<T> {
  return {
    ...row,
    share: scale === 'share',
    value: (v) =>
      whole(v) > 0 ? (scale === 'share' ? part(v) / whole(v) : part(v)) : null,
  };
}

/**
 * The Kennzahlen, in order; the parts of a whole follow the Relativ/Absolut
 * switch.
 */
const figureRows = (
  kind: ApplicantKind,
  scale: ShareScale,
): MetricRow<Figures>[] => [
  applicationsRow(kind),
  partRow<Figures>(scale, {
    label: 'Gebucht',
    // The line-up also has acts that didn't apply.
    description: 'Bewerbungen unter den Acts im Line-up',
    part: (f) => f.booked,
    whole: (f) => f.lineup,
  }),
  {
    label: 'Entfernung',
    description: 'Median',
    value: (f) => f.medianDistance,
    format: (n) => `${numberFormat.format(Math.round(n))} km`,
  },
  partRow<Figures>(scale, {
    label: 'Nicht-männlich',
    description: 'Musiker*innen',
    part: (f) => f.nonMale,
    whole: (f) => f.artists,
  }),
  partRow<Figures>(scale, {
    label: 'Ohne Männer',
    description: 'Bands nur aus nicht-männlichen Mitgliedern',
    part: (f) => f.nonMaleBands,
    whole: (f) => f.sizedBands,
  }),
];

/** The festivals' overall numbers, a column each. */
function Overview({
  data,
  kind,
  scale,
  events,
  pending,
}: {
  data: BookingStats;
  kind: ApplicantKind;
  scale: ShareScale;
  events: BookingEvent[];
  pending: ReadonlySet<string>;
}) {
  const figures = useMemo(
    () => new Map(data.overview.map((o) => [o.eventId, o])),
    [data],
  );
  const rows = useMemo(() => figureRows(kind, scale), [kind, scale]);

  return (
    <Stack gap="3">
      <SectionHeading
        title="Kennzahlen"
        getRows={() =>
          metricsExport(rows, figures, NO_FIGURES, events, 'Kennzahl')
        }
      />
      <MetricsTable
        title="Kennzahl"
        rows={rows}
        values={figures}
        empty={NO_FIGURES}
        events={events}
        pending={pending}
      />
    </Stack>
  );
}

/** A week before the deadline as the axis prints it. */
const weekLabel = (week: number) =>
  week === 0 ? 'Schluss' : week > 0 ? `−${week} Wo.` : `+${-week} Wo.`;

/**
 * Applications so far, week by week up to each festival's deadline (and the
 * stragglers after it), a line per festival, so a year still taking
 * applications can be held against the earlier ones. Its line stops today.
 */
function ApplicationsOverTime({
  weeks,
  events,
}: {
  weeks: BookingStats['weeks'];
  events: BookingEvent[];
}) {
  const data = useMemo(() => {
    // Per picked festival: its applications by week, and its `nowWeek`.
    const byEvent = new Map<
      string,
      {byWeek: Map<number, number>; nowWeek: number | null; sum: number}
    >();
    for (const w of weeks) {
      if (!events.some((e) => e.id === w.eventId)) continue;
      let e = byEvent.get(w.eventId);
      if (!e) {
        e = {byWeek: new Map(), nowWeek: w.nowWeek, sum: 0};
        byEvent.set(w.eventId, e);
      }
      e.byWeek.set(w.week, w.applications);
    }
    const all = [...byEvent.values()].flatMap((e) => [...e.byWeek.keys()]);
    const points: HourlyPoint[] = [];
    for (let week = Math.max(...all); week >= Math.min(...all); week--) {
      const point: HourlyPoint = {label: weekLabel(week)};
      for (const [eventId, e] of byEvent) {
        e.sum += e.byWeek.get(week) ?? 0;
        if (e.nowWeek == null || week >= e.nowWeek) point[eventId] = e.sum;
      }
      points.push(point);
    }
    return points;
  }, [weeks, events]);
  const series = useMemo(() => yearSeries(events), [events]);

  return (
    <Stack gap="3">
      <SectionHeading
        title="Bewerbungseingang"
        getRows={() => hourlyExport(data, series)}
      />
      <Text color="fg.muted" fontSize="sm">
        Bewerbungen insgesamt, nach Wochen vor dem Bewerbungsschluss
      </Text>
      {data.length > 0 && (
        <Suspense fallback={<Loading />}>
          <HourlySalesChart data={data} series={series} variant="compare" />
        </Suspense>
      )}
    </Stack>
  );
}

/** A festival's applications in one dimension, by slice key ('' for none). */
type Slices = {total: number; byKey: Map<string, SliceRow>};

const NONE = '';

const DISTANCE_LABELS = [
  ...DISTANCE_BOUNDS.map((bound, i) =>
    i === 0 ? `unter ${bound} km` : `${DISTANCE_BOUNDS[i - 1]}–${bound} km`,
  ),
  `über ${DISTANCE_BOUNDS[DISTANCE_BOUNDS.length - 1]} km`,
];

/**
 * How a breakdown is drawn: a few ordered slices as a bar per festival split
 * into them; many unordered ones as a heatmap, as they'd need too many
 * colours to tell apart.
 */
type SliceForm = 'stacked' | 'heatmap';

/**
 * The dimensions the applications are broken down by, each with its slices
 * in the order they're listed and the name for applications without one.
 */
const SLICES: {
  dimension: Dimension;
  title: string;
  labels: [string, string][];
  none: string;
  form: SliceForm;
  /** Images before the slices' labels, by key. */
  icons?: ReadonlyMap<string, string>;
}[] = [
  {
    dimension: 'genre',
    title: 'Genre',
    labels: [...GENRE_CATEGORY_LABELS],
    icons: GENRE_CATEGORY_ICONS,
    none: 'keine Angabe',
    form: 'heatmap',
  },
  {
    dimension: 'repertoire',
    title: 'Repertoire',
    labels: Object.entries(REPERTOIRE_LABELS),
    none: 'keine Angabe',
    form: 'stacked',
  },
  {
    dimension: 'distance',
    title: 'Entfernung',
    labels: DISTANCE_LABELS.map((label, i) => [String(i), label]),
    none: 'unbekannt',
    form: 'stacked',
  },
  {
    dimension: 'previouslyPlayed',
    title: 'Schon bei uns gespielt',
    labels: Object.entries(PREVIOUSLY_PLAYED_LABELS),
    none: 'keine Angabe',
    form: 'stacked',
  },
  {
    dimension: 'heardAbout',
    title: 'Aufmerksam geworden durch',
    labels: Object.entries(HEARD_ABOUT_LABELS),
    none: 'keine Angabe',
    form: 'heatmap',
  },
  {
    dimension: 'rating',
    title: 'Bewertungen',
    // As stars, filled up to the rating: ★★☆☆.
    labels: RATING_LABELS.map((_, i) => [
      String(i + 1),
      '★'.repeat(i + 1) + '☆'.repeat(RATING_LABELS.length - i - 1),
    ]),
    none: 'nicht bewertet',
    form: 'stacked',
  },
];

/**
 * Colours for ordered slices: steps of the accent, evenly from light to dark
 * in their order, so the order reads in the colour too; "none" in a neutral
 * grey that sits outside the ramp.
 */
function rampColors(rows: ShareRow[]) {
  const ordered = rows.filter((r) => r.key !== NONE).length;
  let i = 0;
  return rows.map((r) => {
    if (r.key === NONE) return 'bg.emphasized';
    // Steps 200 to 800 of the accent.
    const step = ordered > 1 ? 2 + Math.round((i++ * 6) / (ordered - 1)) : 5;
    return `accent.${step * 100}`;
  });
}

/**
 * The applications in each slice of a dimension, per festival as its share
 * (so years of different size compare) or count, by `scale`: as a bar per
 * festival split into the slices, or as a heatmap (see `SliceForm`); the
 * tooltips have both numbers, the average rating and bookings. Slices no
 * picked festival has are left out.
 */
function SliceSection({
  dimension,
  title,
  labels,
  none,
  form,
  icons,
  rows,
  scale,
  events,
  pending,
}: {
  dimension: Dimension;
  title: string;
  labels: [string, string][];
  none: string;
  form: SliceForm;
  icons?: ReadonlyMap<string, string>;
  rows: SliceRow[];
  scale: ShareScale;
  events: BookingEvent[];
  pending: ReadonlySet<string>;
}) {
  const chartRows = useMemo<ShareRow[]>(() => {
    const byEvent = new Map<string, Slices>();
    for (const r of rows) {
      let s = byEvent.get(r.eventId);
      if (!s) byEvent.set(r.eventId, (s = {total: 0, byKey: new Map()}));
      s.total += r.applications;
      s.byKey.set(r.key ?? NONE, r);
    }
    // The rating slices are the rating: no average of it.
    const rated = dimension !== 'rating';
    const keys: [string, string][] = [...labels, [NONE, none]];
    return keys.flatMap(([key, label]) => {
      const values: ShareRow['values'] = {};
      for (const e of events) {
        const s = byEvent.get(e.id);
        const r = s?.byKey.get(key);
        if (!s || !r) continue;
        values[e.id] = {
          share: share(r.applications, s.total),
          applications: r.applications,
          detail: [
            `${numberFormat.format(r.applications)} Bewerbungen`,
            rated && r.rating != null && `Ø ${ratingFormat.format(r.rating)}`,
            r.booked > 0 && `${numberFormat.format(r.booked)} gebucht`,
          ]
            .filter(Boolean)
            .join(' · '),
        };
      }
      return Object.keys(values).length > 0
        ? [{key, label, icon: icons?.get(key), values}]
        : [];
    });
  }, [rows, dimension, labels, none, icons, events]);
  const columns = useMemo<ShareEvent[]>(
    () => events.map((e) => ({id: e.id, label: eventYear(e.start)})),
    [events],
  );

  return (
    <Stack gap="3">
      <SectionHeading
        title={title}
        getRows={() =>
          chartRows.map((r) => {
            const row: ExportRow = {[title]: r.label};
            for (const e of events) {
              const year = eventYear(e.start);
              const v = r.values[e.id];
              row[year] = v?.applications ?? 0;
              row[`${year} Anteil`] = v?.share ?? 0;
            }
            return row;
          })
        }
      />
      {chartRows.length === 0 ? (
        <Text color="fg.muted">Keine Bewerbungen</Text>
      ) : (
        // Dimmed while the picked festivals' numbers load.
        <Box opacity={pending.size > 0 ? 0.5 : undefined}>
          {form === 'heatmap' ? (
            <SharesHeatmap
              title={title}
              rows={chartRows}
              events={columns}
              scale={scale}
            />
          ) : (
            <Suspense fallback={<Loading />}>
              <StackedSharesChart
                rows={chartRows}
                events={columns}
                colors={rampColors(chartRows)}
                scale={scale}
              />
            </Suspense>
          )}
        </Box>
      )}
    </Stack>
  );
}

/** A festival's applications, and how many each rater rated. */
type RaterFigures = {applications: number; ratings: Map<string, number>};

const NO_RATER_FIGURES: RaterFigures = {applications: 0, ratings: new Map()};

/**
 * Who in the booking team rated how much: per festival the share of the
 * applications they rated or their number of ratings, by `scale`. Most
 * ratings over the picked festivals first.
 */
function RatersSection({
  raters,
  overview,
  scale,
  events,
  pending,
}: {
  raters: BookingStats['raters'];
  overview: BookingStats['overview'];
  scale: ShareScale;
  events: BookingEvent[];
  pending: ReadonlySet<string>;
}) {
  const {values, rows} = useMemo(() => {
    const byEvent = new Map<string, RaterFigures>(
      overview.map((o) => [
        o.eventId,
        {applications: o.applications, ratings: new Map()},
      ]),
    );
    const totals = new Map<
      string,
      {name: string; picture: string | null; ratings: number}
    >();
    for (const r of raters) {
      byEvent.get(r.eventId)?.ratings.set(r.viewerId, r.ratings);
      if (!events.some((e) => e.id === r.eventId)) continue;
      const t = totals.get(r.viewerId) ?? {
        name: r.name,
        picture: r.profilePicture,
        ratings: 0,
      };
      t.ratings += r.ratings;
      totals.set(r.viewerId, t);
    }
    const rows = [...totals]
      .sort(([, a], [, b]) => b.ratings - a.ratings)
      .map(([viewerId, {name, picture}]) =>
        partRow<RaterFigures>(scale, {
          label: name,
          // Not lazy: the avatar keeps its image `hidden` until it has
          // loaded, and browsers never fetch a hidden lazy image.
          icon: <Avatar name={name} src={picture ?? undefined} size="2xs" />,
          part: (f) => f.ratings.get(viewerId) ?? 0,
          whole: (f) => f.applications,
        }),
      );
    return {values: byEvent, rows};
  }, [raters, overview, scale, events]);

  return (
    <Stack gap="3">
      <SectionHeading
        title="Booking-Team"
        getRows={() =>
          metricsExport(rows, values, NO_RATER_FIGURES, events, 'Person')
        }
      />
      {rows.length === 0 ? (
        <Text color="fg.muted">Noch keine Bewertungen</Text>
      ) : (
        <MetricsTable
          title="Bewertungen"
          rows={rows}
          values={values}
          empty={NO_RATER_FIGURES}
          events={events}
          pending={pending}
        />
      )}
    </Stack>
  );
}

/** Which applications the page is about: bands, DJs or both. */
function KindPicker({
  kind,
  onKindChange,
}: {
  kind: ApplicantKind;
  onKindChange: (kind: ApplicantKind) => void;
}) {
  const label = APPLICANT_KINDS.find((k) => k.value === kind)?.label;
  return (
    <MenuRoot>
      <MenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          aria-label={`Bewerbungen: ${label}`}
        >
          {label}
          <LuChevronDown />
        </Button>
      </MenuTrigger>
      <MenuContent>
        <MenuRadioItemGroup
          value={kind}
          onValueChange={(e) => onKindChange(e.value as ApplicantKind)}
        >
          {APPLICANT_KINDS.map((k) => (
            <MenuRadioItem key={k.value} value={k.value}>
              {k.label}
            </MenuRadioItem>
          ))}
        </MenuRadioItemGroup>
      </MenuContent>
    </MenuRoot>
  );
}
