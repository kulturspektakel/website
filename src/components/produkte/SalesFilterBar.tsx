import {Button, HStack} from '@chakra-ui/react';
import {useQuery} from '@tanstack/react-query';
import {createServerFn} from '@tanstack/react-start';
import {and, desc, eq, gte, lte} from 'drizzle-orm';
import {useNavigate, useSearch} from '@tanstack/react-router';
import {useMemo, useState} from 'react';
import {LuChevronDown} from 'react-icons/lu';
import {crewAuth} from '../../server/crewAuth';
import {db} from '../../server/db.server';
import {event} from '../../server/db/schema';
import {EventType} from '../../utils/enums';
import {
  MenuCheckboxItem,
  MenuContent,
  MenuRoot,
  MenuTrigger,
} from '../chakra-snippets/menu';
import {Slider} from '../chakra-snippets/slider';
import {
  eventYear,
  festivalDayLabels,
  festivalHourBounds,
  festivalHourLabel,
  type SalesFilter,
  validateSalesSearch,
  type SalesSearch,
} from '../../utils/salesFilter';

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

export type SalesEvent = Awaited<ReturnType<typeof listSalesEvents>>[number];

/**
 * The festivals to pick from and the picked festivals and hours, as the
 * `SalesFilter` every sales stat is fed. `events` and `filter` are undefined
 * resp. null while the festivals load (and `filter` stays null if there are
 * none). Spread the result into `SalesFilterBar`.
 */
export function useSalesFilter() {
  const {data: events} = useQuery({
    queryKey: ['salesEvents'],
    queryFn: () => listSalesEvents(),
  });
  // Kept in the URL (see `SalesSearch`); the page's route validates it.
  const {
    events: eventsParam,
    from,
    to,
  } = validateSalesSearch(useSearch({strict: false}));
  const navigate = useNavigate();
  // Replaces the history entry, so back leaves the page rather than stepping
  // through every filter tried.
  const setSearch = (patch: SalesSearch) =>
    navigate({
      to: '.',
      search: (prev: Record<string, unknown>) => ({...prev, ...patch}),
      replace: true,
    });
  // Festival hours (see SalesFilter); null while the slider covers it all.
  const range = useMemo<[number, number] | null>(
    () => (from != null && to != null ? [from, to] : null),
    [from, to],
  );

  // Newest first, whatever order they were ticked in. Memoised, like the
  // filter, so memos depending on them only recompute when these change.
  // Nothing picked (or only unknown ids): the latest festival.
  const selected = useMemo(() => {
    if (!events) return [];
    const picked = eventsParam?.split(',') ?? [];
    const found = events.filter((e) => picked.includes(e.id));
    return found.length > 0 ? found : events.slice(0, 1);
  }, [events, eventsParam]);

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

  const onToggleEvent = (id: string) => {
    const ids = selected.map((e) => e.id);
    const next = ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id];
    // At least one festival stays picked.
    if (next.length > 0) setSearch({events: next.join(',')});
  };

  return {
    events,
    selected,
    filter,
    onToggleEvent,
    range,
    onRangeChange: (r: [number, number] | null) =>
      setSearch({from: r?.[0], to: r?.[1]}),
  };
}

/** The festival picker and the festival-hours slider. */
export function SalesFilterBar({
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
  // A mark at each midnight inside the range, named after the day it starts.
  const marks = [];
  for (let h = (Math.floor(min / 24) + 1) * 24; h < max; h += 24) {
    marks.push({value: h, label: dayLabels.get(h / 24) ?? ''});
  }

  return (
    <HStack gap="4" wrap="wrap" align="center">
      <EventPicker
        events={events}
        selected={selected}
        onToggleEvent={onToggleEvent}
      />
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

type PickableEvent = {id: string; name: string; start: Date};

/** A menu to tick the festivals to compare, labelled with the picked years. */
export function EventPicker({
  events,
  selected,
  onToggleEvent,
}: {
  events: PickableEvent[];
  selected: PickableEvent[];
  onToggleEvent: (id: string) => void;
}) {
  const years = selected.map((e) => eventYear(e.start));
  return (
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
  );
}
