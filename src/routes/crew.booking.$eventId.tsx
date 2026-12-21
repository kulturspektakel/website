import {
  forwardRef,
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from 'react';
import {
  createFileRoute,
  lazyFn,
  notFound,
  Outlet,
  useParams,
  useRouter,
} from '@tanstack/react-router';
import {createServerFn} from '@tanstack/react-start';
import {crewAuth} from '../server/crewAuth';
import {
  Box,
  Button,
  type ButtonProps,
  type ConditionalValue,
  Flex,
  HStack,
  Icon,
  IconButton,
  Span,
  Text,
  useBreakpointValue,
} from '@chakra-ui/react';
import {FaFacebook, FaFire, FaInstagram, FaSpotify} from 'react-icons/fa6';
import {LuChevronDown, LuChevronUp, LuFilter, LuSearch} from 'react-icons/lu';
import {
  type Column,
  type ColumnFiltersState,
  type ColumnMeta,
  type Row as TableRow,
  type SortingState,
  type Table,
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getFacetedRowModel,
  getFacetedUniqueValues,
  getFilteredRowModel,
  getSortedRowModel,
  useReactTable,
} from '@tanstack/react-table';
import {useVirtualizer} from '@tanstack/react-virtual';
import type {WithVirtualProps} from '@tanstack/react-db';

import {BAND_GENRE_CATEGORY_OPTIONS} from '../utils/genreCategories';
import {and, eq, inArray} from 'drizzle-orm';
import {db} from '../server/db.server';
import {
  bandApplication,
  bandPlaying,
  event as eventTable,
} from '../server/db/schema';
import {sealBookingQueries} from '../server/realtime.server';
import {Tooltip} from '../components/chakra-snippets/tooltip';
import {BandName} from '../components/booking/BandName';
import {BandApplicationRating} from '../components/booking/BandApplicationRating';
import {
  type BookingApplication,
  type BookingComment,
  type BookingRating,
  bookingCollections,
  useLiveRows,
} from '../components/booking/bookingCollections';
import {type RowCache, reuseRows} from '../components/booking/reuseRows';
import {StageMatrixReadonly} from '../components/booking/StageMatrixReadonly';
import {StageMatrix} from '../components/booking/StageMatrix';
import {
  ALL_STAGE_CELLS,
  countStageCells,
  toStageValue,
  type StageCell,
} from '../components/booking/stageMatrixShared';
import {
  PopoverBody,
  PopoverContent,
  PopoverRoot,
  PopoverTrigger,
} from '../components/chakra-snippets/popover';
import {Tag} from '../components/chakra-snippets/tag';
import {
  MenuCheckboxItem,
  MenuContent,
  MenuRoot,
  MenuTrigger,
} from '../components/chakra-snippets/menu';
import {seo} from '../utils/seo';
import {meanRating} from '../utils/meanRating';
import {BandSearch} from '../components/booking/BandSearch';
import {BookingRowsContext} from '../components/booking/bookingRowsContext';
import {
  DialogCloseTrigger,
  DialogContent,
  DialogRoot,
} from '../components/chakra-snippets/dialog';

// Event ids look like `kult2026`; the previous year's event is `kult2025`.
// Returns null when the id has no trailing year to decrement.
const previousEventId = (eventId: string) => {
  const match = eventId.match(/^(.*?)(\d{4})$/);
  return match ? `${match[1]}${Number(match[2]) - 1}` : null;
};

// Everything the booking page needs from the server: the seals for its live
// queries, plus the one thing that isn't live — who played last year.
const loadBookingPage = createServerFn()
  .middleware([crewAuth])
  .validator((eventId: string) => eventId)
  .handler(async ({data: eventId}) => {
    const prevId = previousEventId(eventId);
    const [event, playedLastYear] = await Promise.all([
      db.query.event.findFirst({
        where: eq(eventTable.id, eventId),
        columns: {id: true},
      }),
      // This event's applications from a band that played the previous one,
      // matched by `normalizedName` (see `normalize_band_name`). Computed on
      // load, so an application that arrives or is renamed while the page is
      // open gets the tag on the next load.
      prevId
        ? db
            .select({id: bandApplication.id})
            .from(bandApplication)
            .where(
              and(
                eq(bandApplication.eventId, eventId),
                inArray(
                  bandApplication.normalizedName,
                  db
                    .select({name: bandPlaying.normalizedName})
                    .from(bandPlaying)
                    .where(eq(bandPlaying.eventId, prevId)),
                ),
              ),
            )
            .then((rows) => rows.map((r) => r.id))
        : [],
    ]);
    if (!event) {
      throw notFound();
    }
    return {
      playedLastYear,
      sealed: await sealBookingQueries(eventId),
    };
  });

// Reach numbers of an application; missing ones count as 0 in the table.
type ReachKey =
  | 'numberOfNonMaleArtists'
  | 'instagramFollower'
  | 'facebookLikes'
  | 'spotifyMonthlyListeners';

// One application as the table shows it: the live application row joined with
// its ratings, tags and comments on the client.
type BandApplicationRow = Omit<BookingApplication, ReachKey> &
  Record<ReachKey, number> & {
    tags: string[];
    playedLastYear: boolean;
    wasContacted: boolean;
    // Sorted by name, so the avatar order doesn't depend on the order rows
    // arrived in.
    raters: BookingRating[];
    averageRating: number | null;
    // Oldest first. With `$hasPendingWrites`, true while a comment is still
    // being saved.
    comments: WithVirtualProps<BookingComment, string>[];
  };

type ComputedTag = {label: string; colorPalette: string};

export type BookingRow = BandApplicationRow & {
  // undefined when the band has no reach numbers on any channel.
  popularityScore: number | undefined;
  computedTags: ComputedTag[];
  // Computed + manual tag labels, combined once for faceting and filtering.
  tagLabels: string[];
};

// Tags derived from the application data (as opposed to the manually assigned
// BandApplicationTags). Add new entries here to introduce more computed tags.
const COMPUTED_TAGS: (ComputedTag & {
  applies: (r: BandApplicationRow) => boolean;
})[] = [
  {
    label: 'FLINTA*',
    colorPalette: 'pink',
    applies: (r) => r.numberOfNonMaleArtists > 0,
  },
  {
    label: 'letztes Jahr',
    colorPalette: 'orange',
    applies: (r) => r.playedLastYear,
  },
  {
    label: 'kommentiert',
    colorPalette: 'blue',
    applies: (r) => r.comments.length > 0,
  },
  {
    label: 'angefragt',
    colorPalette: 'green',
    applies: (r) => r.wasContacted,
  },
];

function computedTagsFor(r: BandApplicationRow): ComputedTag[] {
  return COMPUTED_TAGS.filter((t) => t.applies(r)).map(
    ({label, colorPalette}) => ({label, colorPalette}),
  );
}

// Lazy: `loader` and `onLeave` aren't code-split, so a static import would put
// TanStack DB and the Neon realtime client in the main client bundle and the
// server's cold start. The component's own use is in its split chunk.
const preloadBookingCollections = lazyFn(
  () => import('../components/booking/bookingCollections'),
  'preloadBookingCollections',
);
const disposeBookingCollections = lazyFn(
  () => import('../components/booking/bookingCollections'),
  'disposeBookingCollections',
);

export const Route = createFileRoute('/crew/booking/$eventId')({
  component: BookingPage,
  // Browser-only: the live collections (see bookingCollections.ts) subscribe
  // from the browser, so there's nothing to render on the server. The detail
  // and contact child routes inherit this.
  ssr: false,
  loader: async ({params}) => {
    const {playedLastYear, sealed} = await loadBookingPage({
      data: params.eventId,
    });
    await preloadBookingCollections(params.eventId, sealed);
    return {playedLastYear};
  },
  // The loader creates the event's live collections, and leaving the route
  // disposes them. So it runs exactly once per visit: not on intent-preload
  // (hovering a link would start subscriptions nobody cleans up), and not when
  // a child route opens (the data is live; it would only mint unused seals).
  preload: false,
  shouldReload: ({cause}) => cause === 'enter',
  onLeave: ({params}) => {
    void disposeBookingCollections(params.eventId);
  },
  // Layout route: opts out of pending UI so its shell survives child navigation.
  // See the same line on `/_main` and `/crew`.
  pendingMs: Infinity,
  head: () => seo({title: 'Bandbewerbungen'}),
});

// The trigger shared by every column filter (checkbox menus and the stage
// popover): a filter icon in the accent colour (blue, yellow in dark) when
// active, muted otherwise. `iconOnly` shrinks it to just the icon for headers
// that also sort. Stops click
// propagation so opening the filter never toggles the column's sort, then runs
// the open handler that MenuTrigger/PopoverTrigger inject via `asChild`.
const FilterTriggerButton = forwardRef<
  HTMLButtonElement,
  ButtonProps & {title?: string; active: boolean; iconOnly?: boolean}
>(function FilterTriggerButton(
  {title, active, iconOnly, onClick, ...rest},
  ref,
) {
  return (
    <Button
      ref={ref}
      variant="ghost"
      size="xs"
      px="1"
      minW="auto"
      w={iconOnly ? 'auto' : 'full'}
      color="inherit"
      fontWeight="inherit"
      fontSize="inherit"
      onClick={(e) => {
        e.stopPropagation();
        onClick?.(e);
      }}
      {...rest}
    >
      {title}
      <Icon
        as={LuFilter}
        boxSize="3.5"
        ml={iconOnly ? undefined : 'auto'}
        color={active ? 'accent.solid' : 'fg.subtle'}
        _groupHover={active ? undefined : {color: 'fg.muted'}}
      />
    </Button>
  );
});

// Shared filter state for every column filter. Mirrors the committed value in
// local state so the control (checkbox / matrix dot / active icon) updates
// instantly, and commits the actual column filter — whose recompute re-filters
// and re-facets all rows — inside a transition so it never blocks the click. One
// place, so all filters stay responsive on large lists.
function useColumnFilter<T>(column: Column<BookingRow, unknown>) {
  const [value, setValue] = useState<T | undefined>(
    () => column.getFilterValue() as T | undefined,
  );
  const [, startTransition] = useTransition();
  const setFilter = (next: T | undefined) => {
    setValue(next);
    startTransition(() => column.setFilterValue(next));
  };
  return [value, setFilter] as const;
}

// Multi-select filter rendered inside a column header. A column with no active
// selection shows a muted filter icon; once values are picked the icon turns
// the accent colour. Pass `iconOnly` when the header also sorts — the trigger
// then shrinks to just the icon.
function FilterMenu({
  column,
  options,
  title,
  iconOnly,
}: {
  column: Column<BookingRow, unknown>;
  options: {value: string; label: string}[];
  title?: string;
  iconOnly?: boolean;
}) {
  const [value, setFilter] = useColumnFilter<string[]>(column);
  const selected = value ?? [];
  const toggle = (v: string) => {
    const next = selected.includes(v)
      ? selected.filter((x) => x !== v)
      : [...selected, v];
    setFilter(next.length ? next : undefined);
  };
  return (
    <MenuRoot closeOnSelect={false} positioning={{placement: 'bottom-end'}}>
      <MenuTrigger asChild>
        <FilterTriggerButton
          title={title}
          active={selected.length > 0}
          iconOnly={iconOnly}
        />
      </MenuTrigger>
      <MenuContent maxH="xs" overflowY="auto">
        {options.map((o) => (
          <MenuCheckboxItem
            key={o.value}
            value={o.value}
            checked={selected.includes(o.value)}
            onCheckedChange={() => toggle(o.value)}
          >
            {o.label}
          </MenuCheckboxItem>
        ))}
      </MenuContent>
    </MenuRoot>
  );
}

// Tags are free-form, so derive the option list from the column's faceted unique
// values (TanStack faceting). This also narrows the list to tags still present
// under any active genre filter.
function TagFilterHeader({column}: {column: Column<BookingRow, unknown>}) {
  const facetedValues = column.getFacetedUniqueValues() as Map<string, number>;
  const options = useMemo(
    () =>
      Array.from(facetedValues.keys())
        .sort((a, b) => a.localeCompare(b))
        .map((t) => ({value: t, label: t})),
    [facetedValues],
  );
  return <FilterMenu title="Tags" column={column} options={options} />;
}

// "Bühne" header + filter. Unlike the other filters (checkbox menus), the stage
// filter is a cell picker: it opens a Popover (not a Menu — the matrix owns arrow
// keys) holding the multi-select StageMatrix bound to the column's filter value
// (an array of {row, col} cells).
function StageFilterHeader({
  column,
  table,
}: {
  column: Column<BookingRow, unknown>;
  table: Table<BookingRow>;
}) {
  const [value, setFilter] = useColumnFilter<StageCell[]>(column);
  // Applications per cell across the whole event (ignoring all filters).
  const rows = table.options.data;
  const counts = useMemo(() => countStageCells(rows), [rows]);
  const selected = value ?? [];
  const onChange = (cells: StageCell[]) =>
    setFilter(cells.length ? cells : undefined);

  return (
    <PopoverRoot positioning={{placement: 'bottom-end'}}>
      <PopoverTrigger asChild>
        <FilterTriggerButton title="Bühne" active={selected.length > 0} />
      </PopoverTrigger>
      <PopoverContent w="auto">
        <PopoverBody>
          <StageMatrix
            multiple
            value={selected}
            onChange={onChange}
            counts={counts}
          />
          <HStack gap="2" mt="3">
            <Button
              flex="1"
              size="xs"
              variant="outline"
              onClick={() => onChange(ALL_STAGE_CELLS)}
            >
              Alle
            </Button>
            <Button
              flex="1"
              size="xs"
              variant="outline"
              onClick={() => onChange([])}
            >
              Keine
            </Button>
          </HStack>
        </PopoverBody>
      </PopoverContent>
    </PopoverRoot>
  );
}

// Header with a truncating label and the compact filter icon, plus optional
// extra icon buttons (`actions`) before it. For a sortable column the table
// wraps this with the sort arrows.
function LabeledFilterHeader({
  title,
  column,
  options,
  actions,
}: {
  title: string;
  column: Column<BookingRow, unknown>;
  options: {value: string; label: string}[];
  actions?: React.ReactNode;
}) {
  return (
    <HStack gap="1" w="full" justify="space-between" minW="0">
      <Span truncate>{title}</Span>
      <HStack gap="0" flexShrink="0">
        {actions}
        <FilterMenu column={column} options={options} iconOnly />
      </HStack>
    </HStack>
  );
}

// Opens the band search (also on Cmd+F), styled like the filter icon next to
// it.
function SearchButton({onClick}: {onClick: () => void}) {
  return (
    <Tooltip content="Band suchen (⌘F)" positioning={{placement: 'top'}}>
      <IconButton
        aria-label="Band suchen"
        variant="ghost"
        size="xs"
        minW="auto"
        px="1"
        color="fg.subtle"
        _groupHover={{color: 'fg.muted'}}
        onClick={onClick}
      >
        <Icon as={LuSearch} boxSize="3.5" />
      </IconButton>
    </Tooltip>
  );
}

// The Bewertung filter is a single on/off option modelled as a one-entry
// FilterMenu so it shares the standard filter icon and styling.
const HIDE_REJECTED = 'hideRejected';
const RATING_FILTER_OPTIONS = [
  {value: HIDE_REJECTED, label: '1,0-Bewertungen ausblenden'},
];

// The log-space window each reach number is scored across: `floor` maps to 0,
// `ceiling` to 1. Both are fixed rather than derived from the current
// applications — normalising against the dataset maximum meant any band that
// topped a channel scored a perfect 1.0 (with sparse data, most of them, since
// bands rarely have numbers for the same channel) and rescaled every flame
// whenever a new application came in.
//
// Calibrated against all 3390 applications on record, using the 10th and 99th
// percentile of the non-zero values per channel. Percentiles rather than the
// observed range because the top of each channel is contaminated by
// wrong-artist Spotify matches (98M and 30M monthly listeners, plus a "Test"
// entry) that a min/max scale would anchor the whole festival to. Spotify sits
// on a very different scale from the two follower counts — median 129 against
// 621 and 532 — which is why it gets its own window; as calibrated, equal
// percentiles across the three channels land on near-equal scores.
const POPULARITY_SCALE = {
  instagramFollower: {floor: 100, ceiling: 15_000},
  facebookLikes: {floor: 100, ceiling: 15_000},
  spotifyMonthlyListeners: {floor: 10, ceiling: 200_000},
} as const;

// Reach is log-distributed, so score on a log scale: each order of magnitude is
// worth the same step regardless of where in the range it falls.
function channelScore(
  value: number,
  {floor, ceiling}: {floor: number; ceiling: number},
): number {
  const span = Math.log10(1 + ceiling) - Math.log10(1 + floor);
  return Math.max(
    0,
    Math.min(1, (Math.log10(1 + value) - Math.log10(1 + floor)) / span),
  );
}

// Everything one table row is built from: its application and that
// application's slices of the other collections.
type RowInputs = Pick<BandApplicationRow, 'playedLastYear' | 'tags'> & {
  application: BookingApplication;
  raters: BandApplicationRow['raters'];
  comments: BandApplicationRow['comments'];
};

// The table's rows, joined on the client from the event's live collections and
// rejoined whenever any of them changes. A row whose inputs didn't change keeps
// its object (see `reuseRows`), so the memoized `RowCells` skips it: a remote
// edit re-renders only the rows it touched. Built once by the page and shared
// with the detail modal through `BookingRowsContext`, so both show the same
// (optimistic) state.
function useBookingRows(eventId: string) {
  const {playedLastYear} = Route.useLoaderData();
  const live = bookingCollections(eventId);
  const applications = useLiveRows(live.applications);
  const ratings = useLiveRows(live.ratings);
  const tags = useLiveRows(live.tags);
  const comments = useLiveRows(live.comments);
  const rowCache = useRef<RowCache<RowInputs, BookingRow>>(new Map());

  return useMemo(() => {
    const lastYear = new Set(playedLastYear);
    const ratersByApplication = groupBy(ratings, (r) => r.bandApplicationId);
    const tagsByApplication = groupBy(tags, (t) => t.bandApplicationId);
    const commentsByApplication = groupBy(comments, (c) => c.bandApplicationId);

    const items = [...applications]
      // Oldest first so the newest applications land at the bottom.
      .sort(
        (a, b) =>
          a.createdAt.getTime() - b.createdAt.getTime() ||
          a.id.localeCompare(b.id),
      )
      .map((a): [string, RowInputs] => [
        a.id,
        {
          application: a,
          playedLastYear: lastYear.has(a.id),
          // `groupBy` returns fresh arrays, so sorting in place is fine.
          raters: (ratersByApplication.get(a.id) ?? []).sort((x, y) =>
            x.displayName.localeCompare(y.displayName),
          ),
          tags: (tagsByApplication.get(a.id) ?? [])
            .map((t) => t.tag)
            .sort((x, y) => x.localeCompare(y)),
          comments: (commentsByApplication.get(a.id) ?? []).sort(
            (x, y) => x.createdAt.getTime() - y.createdAt.getTime(),
          ),
        },
      ]);
    // Reading and replacing the cache during render is safe even for a
    // discarded render: reuse is decided by value, never by which pass built
    // the cached row.
    const {rows, cache} = reuseRows(rowCache.current, items, buildRow);
    rowCache.current = cache;
    return rows;
  }, [playedLastYear, applications, ratings, tags, comments]);
}

function buildRow({application: a, raters, ...rest}: RowInputs): BookingRow {
  return decorateRow({
    ...a,
    ...rest,
    numberOfNonMaleArtists: a.numberOfNonMaleArtists ?? 0,
    instagramFollower: a.instagramFollower ?? 0,
    facebookLikes: a.facebookLikes ?? 0,
    spotifyMonthlyListeners: a.spotifyMonthlyListeners ?? 0,
    wasContacted: a.contactedByViewerId != null,
    raters,
    averageRating: meanRating(raters),
  });
}

function groupBy<T>(items: T[], key: (item: T) => string) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = groups.get(key(item));
    if (group) {
      group.push(item);
    } else {
      groups.set(key(item), [item]);
    }
  }
  return groups;
}

function decorateRow(r: BandApplicationRow): BookingRow {
  // Take the best channel rather than the mean: a band shouldn't be dragged
  // down for not having a Facebook page, nor lifted up for having only one.
  const scores = (
    Object.keys(POPULARITY_SCALE) as (keyof typeof POPULARITY_SCALE)[]
  )
    .filter((key) => r[key] > 0)
    .map((key) => channelScore(r[key], POPULARITY_SCALE[key]));
  const computedTags = computedTagsFor(r);
  return {
    ...r,
    // undefined, not 0, when we have no numbers at all — the flame is hidden
    // entirely and `sortUndefined` parks the row last.
    popularityScore: scores.length ? Math.max(...scores) : undefined,
    computedTags,
    tagLabels: [...computedTags.map((t) => t.label), ...r.tags],
  };
}

// Rows are a fixed height so the virtualizer can position them by pure math
// (estimateSize is exact — no per-row measurement/ResizeObserver). Both the
// virtualizer estimate and the row's `h` read this constant, so the DOM row
// (box-sizing: border-box) is exactly ROW_HEIGHT — keep it that way (don't add
// margins or a taller border). Every cell's content must fit; the tags cell
// clips to a single row (see below).
const ROW_HEIGHT = 56;

// The sticky header shares the scroll container with the rows (so both scroll
// sideways together), so the virtualizer needs its exact height to offset the
// rows and keep scrolled-to rows out from under it.
const HEADER_HEIGHT = 44;

// Below this width the table scrolls horizontally instead of squeezing the
// name and tags columns.
const TABLE_MIN_WIDTH = '820px';

const col = createColumnHelper<BookingRow>();

const columns = [
  col.display({
    id: 'index',
    header: '#',
    cell: ({row}) => (
      <Span color="fg.muted" whiteSpace="nowrap">
        {row.index + 1}
      </Span>
    ),
    meta: {width: '40px', align: 'right'},
  }),
  col.accessor('bandname', {
    header: ({column, table}) => (
      <LabeledFilterHeader
        title="Name"
        column={column}
        options={BAND_GENRE_CATEGORY_OPTIONS}
        actions={<SearchButton onClick={table.options.meta!.openSearch} />}
      />
    ),
    // Not sortable (the search button finds a band by name). Filters by genre
    // category (moved here from the old genre column); the filter reads
    // `genreCategory` off the row, not this column's accessor value.
    enableSorting: false,
    filterFn: (row, _columnId, filterValue: string[]) =>
      !filterValue?.length || filterValue.includes(row.original.genreCategory),
    cell: ({row}) => (
      <BandName
        bandname={row.original.bandname}
        genre={row.original.genre}
        genreCategory={row.original.genreCategory}
        imageUrl={row.original.imageUrl}
      />
    ),
    meta: {flex: '1 1 0'},
  }),
  col.accessor('distance', {
    header: 'Ort',
    sortingFn: 'basic',
    sortUndefined: 'last',
    cell: ({row}) => (
      <Box>
        <Text truncate>{row.original.city}</Text>
        {row.original.distance != null && (
          <Text fontSize="sm" color="fg.muted">
            {Math.round(row.original.distance)} km
          </Text>
        )}
      </Box>
    ),
    meta: {width: '140px'},
  }),
  col.accessor('averageRating', {
    header: ({column}) => (
      <LabeledFilterHeader
        title="Bewertung"
        column={column}
        options={RATING_FILTER_OPTIONS}
      />
    ),
    sortingFn: 'basic',
    sortUndefined: 'last',
    // When the filter is active (default), hide effectively-rejected bands: an
    // average of exactly 1.0 with at least two raters.
    filterFn: (row, _columnId, filterValue: string[]) =>
      !filterValue?.includes(HIDE_REJECTED) ||
      !(row.original.averageRating === 1 && row.original.raters.length >= 2),
    cell: ({row}) => (
      <BandApplicationRating
        applicationId={row.original.id}
        raters={row.original.raters}
        averageRating={row.original.averageRating}
        size="md"
        hideRatersBelow="md"
      />
    ),
    // Narrow screens drop the rater avatars (stars + average only).
    meta: {width: {base: '150px', md: '215px'}},
  }),
  col.display({
    id: 'stage',
    header: ({column, table}) => (
      <StageFilterHeader column={column} table={table} />
    ),
    enableSorting: false,
    // Exact-cell match: a row matches if its assigned (row, col) is among the
    // picked cells. Unassigned rows (null) match nothing, so they drop out when a
    // filter is active; "between" cells are their own selectable cells.
    filterFn: (row, _columnId, filterValue: StageCell[]) =>
      !filterValue?.length ||
      filterValue.some(
        (c) =>
          c.row === row.original.stageRow && c.col === row.original.stageColumn,
      ),
    cell: ({row}) => (
      <StageMatrixReadonly
        value={toStageValue(row.original.stageRow, row.original.stageColumn)}
      />
    ),
    meta: {width: {base: '60px', md: '90px'}, align: 'center'},
  }),
  col.accessor('popularityScore', {
    header: 'Popularität',
    sortingFn: 'basic',
    sortUndefined: 'last',
    cell: ({row}) => {
      const s = row.original.popularityScore;
      if (s == null) {
        return null;
      }
      const stats = [
        {icon: FaInstagram, value: row.original.instagramFollower},
        {icon: FaFacebook, value: row.original.facebookLikes},
        {icon: FaSpotify, value: row.original.spotifyMonthlyListeners},
      ].filter(({value}) => value > 0);
      return (
        <Tooltip
          openOnTap
          positioning={{placement: 'top'}}
          content={
            <Box>
              {stats.map(({icon, value}, i) => (
                <HStack key={i} gap="3" justify="space-between">
                  <Icon as={icon} />
                  <Text>{value.toLocaleString('de-DE')}</Text>
                </HStack>
              ))}
            </Box>
          }
        >
          <Flex justify="center" align="center" h="full">
            <FaFire
              color={`hsl(${220 + s * 120}, 100%, 50%)`}
              size={12 + s * 16}
            />
          </Flex>
        </Tooltip>
      );
    },
    meta: {width: '90px'},
  }),
  col.accessor('tags', {
    header: ({column}) => <TagFilterHeader column={column} />,
    enableSorting: false,
    // Both the computed tags (FLINTA*, "letztes Jahr", …) and the manually
    // assigned tags are filterable; faceting and the filter share the same
    // combined label list.
    filterFn: (row, _columnId, filterValue: string[]) =>
      !filterValue?.length ||
      filterValue.some((f) => row.original.tagLabels.includes(f)),
    getUniqueValues: (row) => row.tagLabels,
    cell: ({row}) => (
      <HStack gap="1" overflow="hidden">
        {row.original.computedTags.map((t) => (
          <Tag key={t.label} colorPalette={t.colorPalette} size="sm">
            {t.label}
          </Tag>
        ))}
        {row.original.tags.map((t) => (
          <Tag key={t} colorPalette="gray" size="sm">
            {t}
          </Tag>
        ))}
      </HStack>
    ),
    meta: {flex: '1 1 0', width: '160px'},
  }),
];

// Shared sizing/alignment props for a header or body cell, derived from the
// column's `meta`. Keeps header and body columns in lockstep.
function cellLayout(meta: ColumnMeta<BookingRow, unknown> | undefined) {
  return {
    flex: meta?.flex ?? '0 0 auto',
    w: meta?.width,
    flexShrink: meta?.flex ? undefined : 0,
    textAlign: meta?.align,
  } as const;
}

// Up/down chevrons that are always visible on sortable columns. Both are light
// (and darken on header hover); the active sort direction is shown in full dark.
function SortArrows({sorted}: {sorted: false | 'asc' | 'desc'}) {
  const arrow = (active: boolean) => ({
    boxSize: '3',
    color: active ? 'accent.solid' : 'fg.subtle',
    _groupHover: active ? undefined : {color: 'fg.muted'},
  });
  return (
    <Flex direction="column" lineHeight="0" flexShrink="0">
      <Icon as={LuChevronUp} mb="-1" {...arrow(sorted === 'asc')} />
      <Icon as={LuChevronDown} {...arrow(sorted === 'desc')} />
    </Flex>
  );
}

// A row's cells are expensive to render (avatars, several tooltips per rating),
// so they re-render only when what they show changes. TanStack creates new
// `Row` objects whenever `data` changes, but the cells read nothing from it
// except `original` (kept for unchanged applications, see `useBookingRows`)
// and `index` (the "#" column; also determines `row.id`). Columns and their
// visibility never change, and the active-row highlight lives on the parent.
const RowCells = memo(
  function RowCells({row}: {row: TableRow<BookingRow>}) {
    return (
      <>
        {row.getVisibleCells().map((cell) => (
          <Box
            key={cell.id}
            {...cellLayout(cell.column.columnDef.meta)}
            px="2"
            py="1"
            minW="0"
          >
            {flexRender(cell.column.columnDef.cell, cell.getContext())}
          </Box>
        ))}
      </>
    );
  },
  (prev, next) =>
    prev.row.original === next.row.original &&
    prev.row.index === next.row.index,
);

// The visible row Arrow Down/Up would open next, stepping from where the open
// application last sat (`last`, kept up to date on every render). When its row
// has dropped out of the filtered list, the row now at that index is the next
// one. Undefined at either end of the list, or when the open application was
// never in the visible list (e.g. a deep link to a filtered-out band).
function neighborId(
  rows: TableRow<BookingRow>[],
  last: {id: string; index: number} | null,
  applicationId: string | undefined,
  direction: 1 | -1,
): string | undefined {
  if (!last || last.id !== applicationId) return undefined;
  const present = rows[last.index]?.original.id === applicationId;
  const next =
    direction === -1 ? last.index - 1 : present ? last.index + 1 : last.index;
  return rows[next]?.original.id;
}

function BookingPage() {
  const {eventId} = Route.useParams();
  const data = useBookingRows(eventId);
  const navigate = Route.useNavigate();
  // The detail dialog is fullscreen on phones, where the centered xl box left
  // only a sliver of table around it and little room for the content. Picked
  // here rather than as a responsive `size`: Chakra resets at `md` only what
  // `xl` sets (its width), so `full`'s height, margin and square corners
  // leaked onto desktop. `ssr: false` because the page only renders in the
  // browser, so the first render already has the right size.
  const dialogSize = useBreakpointValue({base: 'full', md: 'xl'} as const, {
    ssr: false,
  });

  // Band search dialog: opened by Cmd+F or the Name header's search button.
  const [searchOpen, setSearchOpen] = useState(false);
  const [sorting, setSorting] = useState<SortingState>([]);
  // The rating filter starts on, hiding effectively-rejected bands (see the
  // averageRating column's filterFn). The header toggle removes it.
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([
    {id: 'averageRating', value: [HIDE_REJECTED]},
  ]);

  const table = useReactTable({
    data,
    columns,
    state: {sorting, columnFilters},
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
    enableSortingRemoval: true,
    meta: {openSearch: () => setSearchOpen(true)},
  });

  const rows = table.getRowModel().rows;
  const scrollRef = useRef<HTMLDivElement>(null);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    // Rows are fixed height, so this is exact — the virtualizer never needs to
    // measure a rendered row (no ResizeObserver / offsetHeight reads).
    estimateSize: () => ROW_HEIGHT,
    // The rows start below the sticky header inside the scroll element, and
    // `scrollToIndex` must leave room for the header above the target row.
    scrollMargin: HEADER_HEIGHT,
    scrollPaddingStart: HEADER_HEIGHT,
    // Render a generous buffer above/below the viewport so fast scrolling
    // doesn't outrun row rendering and flash empty rows. Rows are expensive
    // (several tooltips + avatars each), so this only softens the gap on a hard
    // fling rather than eliminating it.
    overscan: 40,
  });

  // `rows` gets a fresh identity on every render, filter and live change; read
  // it through a ref so the effects below run once per opened modal, not on
  // every row change (which would snap the table back to the open row whenever
  // anyone edits anything).
  const rowsRef = useRef(rows);
  rowsRef.current = rows;

  // When a detail modal is open (incl. deep-links and search selections),
  // scroll the table to the corresponding row — but only if it isn't already
  // visible (`align: 'auto'` is a no-op for in-view rows). `strict: false`
  // reads the optional child-route param.
  const {applicationId} = useParams({strict: false});
  useEffect(() => {
    if (!applicationId) return;
    const index = rowsRef.current.findIndex(
      (r) => r.original.id === applicationId,
    );
    if (index >= 0) {
      virtualizer.scrollToIndex(index, {align: 'auto'});
    }
  }, [applicationId, virtualizer]);

  // Where the open application last sat in the visible rows. The modal stays
  // open when its row drops out of the filtered list (rated as rejected,
  // tagged, …), and the arrows then step from the gap it left: the row now at
  // that index is the next one, the row before it the previous one.
  const lastPositionRef = useRef<{id: string; index: number} | null>(null);
  if (applicationId) {
    const index = rows.findIndex((r) => r.original.id === applicationId);
    if (index >= 0) {
      lastPositionRef.current = {id: applicationId, index};
    }
  }

  // While a detail modal is open, Arrow Up/Down step to the previous/next row in
  // the current (filtered + sorted) order. Skip when a nested control already
  // handled the key (stage grid, combobox — they call preventDefault) or when
  // the user is typing/moving a caret in a text field.
  useEffect(() => {
    if (!applicationId) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, [contenteditable="true"]')) return;
      const next = neighborId(
        rowsRef.current,
        lastPositionRef.current,
        applicationId,
        e.key === 'ArrowDown' ? 1 : -1,
      );
      if (!next) return;
      e.preventDefault();
      navigate({
        to: '/crew/booking/$eventId/$applicationId',
        params: {eventId, applicationId: next},
      });
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [applicationId, navigate, eventId]);

  // Preload the detail of the row Arrow Down opens next, so stepping through
  // the list doesn't wait on the detail loader each time.
  const router = useRouter();
  useEffect(() => {
    if (!applicationId) return;
    const next = neighborId(
      rowsRef.current,
      lastPositionRef.current,
      applicationId,
      1,
    );
    if (!next) return;
    router
      .preloadRoute({
        to: '/crew/booking/$eventId/$applicationId',
        params: {eventId, applicationId: next},
      })
      // Only a head start: a failed preload just loads on navigation.
      .catch(() => {});
  }, [applicationId, eventId, router]);

  return (
    <Box h="100dvh" display="flex" flexDirection="column">
      {/* One scroll container for header and body, so they scroll sideways
          together on narrow screens; the header sticks to the top. */}
      <Box ref={scrollRef} flex="1" minH="0" overflow="auto">
        <Box minW={TABLE_MIN_WIDTH}>
          {/* Header */}
          <Flex
            position="sticky"
            top="0"
            zIndex="1"
            bg="bg.muted"
            borderBottomWidth="1px"
            fontWeight="bold"
            fontSize="sm"
            userSelect="none"
            h={`${HEADER_HEIGHT}px`}
            align="center"
          >
            {table.getHeaderGroups()[0].headers.map((header) => {
              const sorted = header.column.getIsSorted();
              const active = sorted !== false || header.column.getIsFiltered();
              return (
                <Box
                  key={header.id}
                  {...cellLayout(header.column.columnDef.meta)}
                  className="group"
                  px="2"
                  whiteSpace="nowrap"
                  color={active ? 'accent.solid' : undefined}
                  cursor={header.column.getCanSort() ? 'pointer' : 'default'}
                  onClick={header.column.getToggleSortingHandler()}
                >
                  {header.column.getCanSort() ? (
                    <Flex align="center" gap="1">
                      <Box minW="0" flex="1" truncate>
                        {flexRender(
                          header.column.columnDef.header,
                          header.getContext(),
                        )}
                      </Box>
                      <SortArrows sorted={sorted} />
                    </Flex>
                  ) : (
                    flexRender(
                      header.column.columnDef.header,
                      header.getContext(),
                    )
                  )}
                </Box>
              );
            })}
          </Flex>

          {/* Body */}
          <Box position="relative" h={`${virtualizer.getTotalSize()}px`}>
            {virtualizer.getVirtualItems().map((vItem) => {
              const row = rows[vItem.index];
              const active = row.original.id === applicationId;
              return (
                <Flex
                  key={row.id}
                  position="absolute"
                  top="0"
                  left="0"
                  w="full"
                  transform={`translateY(${vItem.start - HEADER_HEIGHT}px)`}
                  borderBottomWidth="1px"
                  align="center"
                  h={`${ROW_HEIGHT}px`}
                  overflow="hidden"
                  fontSize="sm"
                  cursor="pointer"
                  bg={active ? 'bg.emphasized' : undefined}
                  _hover={active ? undefined : {bg: 'bg.muted'}}
                  onClick={() =>
                    navigate({
                      to: '/crew/booking/$eventId/$applicationId',
                      params: {eventId, applicationId: row.original.id},
                    })
                  }
                >
                  <RowCells row={row} />
                </Flex>
              );
            })}
          </Box>
        </Box>
      </Box>

      {/* Persistent detail dialog: the shell stays mounted across
          $applicationId changes so navigating between bands (and the loading
          spinner in between) swaps only the body — no open/close animation.
          The enter/exit animation plays only when opening from / closing to the
          table. */}
      <DialogRoot
        open={!!applicationId}
        onOpenChange={(e) => {
          if (!e.open) {
            navigate({to: '/crew/booking/$eventId', params: {eventId}});
          }
        }}
        placement="center"
        size={dialogSize}
        scrollBehavior="inside"
      >
        <DialogContent>
          <DialogCloseTrigger />
          <BookingRowsContext.Provider value={data}>
            <Outlet />
          </BookingRowsContext.Provider>
        </DialogContent>
      </DialogRoot>

      <BandSearch
        bands={data}
        eventId={eventId}
        navigate={navigate}
        open={searchOpen}
        setOpen={setSearchOpen}
      />
    </Box>
  );
}

declare module '@tanstack/react-table' {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface TableMeta<TData extends unknown> {
    // Lets the Name header open the page's band search.
    openSearch: () => void;
  }
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TData extends unknown, TValue> {
    flex?: string;
    width?: ConditionalValue<string>;
    align?: 'left' | 'center' | 'right';
  }
}
