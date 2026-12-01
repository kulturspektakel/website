import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import {
  Box,
  Button,
  Flex,
  HStack,
  IconButton,
  Stack,
  Text,
  VisuallyHidden,
  type SystemStyleObject,
} from '@chakra-ui/react';
import {LuChevronLeft, LuChevronRight} from 'react-icons/lu';
import {locale} from '../../utils/dateUtils';
import {pickDay, type Selection} from './selection';

// Booked days are hatched rather than coloured, so the three states read by
// shape and fill alone: outlined (available), solid (selected), hatched
// (booked).
const HATCH =
  'repeating-linear-gradient(135deg, transparent 0 4px, var(--chakra-colors-offwhite-300) 4px 5px)';

// One shared style object for every day, with the state in `data-state`: all
// 365 days then share a single generated class, and a state change only flips
// an attribute instead of making Chakra build new styles. Plain hover is
// CSS-only, so it never touches React.
const dayStyles: SystemStyleObject = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '0.5',
  w: '11',
  h: '16',
  flexShrink: 0,
  scrollSnapAlign: 'start',
  borderRadius: 'md',
  borderWidth: '1px',
  borderColor: 'offwhite.400',
  cursor: 'pointer',
  userSelect: 'none',
  '&[data-state=available]:hover': {bg: 'offwhite.200'},
  _focusVisible: {
    outline: '2px solid',
    outlineColor: 'brand.900',
    outlineOffset: '2px',
  },
  '&[data-state=selected]': {
    bg: 'brand.900',
    borderColor: 'brand.900',
    color: 'offwhite.100',
  },
  // The range a second pick would make, while choosing it.
  '&[data-state=preview]': {
    bg: 'offwhite.300',
    borderColor: 'brand.900',
  },
  '&[data-state=booked]': {
    cursor: 'not-allowed',
    borderColor: 'offwhite.300',
    bg: 'transparent',
    bgImage: HATCH,
    // Lighter than fg.muted: disabled content is exempt from WCAG's contrast
    // minimum, and "belegt" is in the accessible name.
    color: 'offwhite.500',
  },
  '& [data-part=weekday]': {
    fontSize: '2xs',
    lineHeight: '1',
    textTransform: 'uppercase',
  },
  '&[data-weekend]:not([data-state=selected]) [data-part=weekday]': {
    opacity: 0.6,
  },
  '& [data-part=number]': {fontSize: 'md', lineHeight: '1.2'},
  '&[data-state=booked] [data-part=number]': {
    textDecoration: 'line-through',
  },
  '&[data-today] [data-part=number]': {fontWeight: 'bold'},
  // Today's marker: a dot, so it doesn't compete with the three states.
  '& [data-part=today]': {boxSize: '1', borderRadius: 'full'},
  '&[data-today] [data-part=today]': {bg: 'currentColor'},
};

const listboxStyles: SystemStyleObject = {
  display: 'flex',
  overflowX: 'auto',
  scrollSnapType: 'x proximity',
  // Room for the focus ring, which `overflow` would otherwise clip.
  p: '1',
  pb: '3',
  // Fades the right edge so a strip cut off between days still reads as
  // scrollable; `pe` lets the last day scroll clear of the fade.
  pe: '6',
  maskImage:
    'linear-gradient(to right, black calc(100% - 1.5rem), transparent)',
  gap: '6',
};

// Days are handled as plain `YYYY-MM-DD` calendar dates (already resolved to
// Europe/Berlin on the server), so all date math here runs in UTC and can't be
// shifted by the browser's own timezone.
function parseDay(day: string) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function dayKey(date: Date) {
  return date.toISOString().slice(0, 10);
}

const monthFormat = new Intl.DateTimeFormat(locale, {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const weekdayFormat = new Intl.DateTimeFormat(locale, {
  weekday: 'short',
  timeZone: 'UTC',
});
const longDayFormat = new Intl.DateTimeFormat(locale, {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const shortDayFormat = new Intl.DateTimeFormat(locale, {
  weekday: 'short',
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});

type CalendarDay = {
  key: string;
  date: Date;
  month: number;
  booked: boolean;
  today: boolean;
  weekend: boolean;
  label: string;
  weekday: string;
};

function buildDays(today: string, months: number, booked: Set<string>) {
  const start = parseDay(today);
  const until = new Date(
    Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + months, 1),
  );
  const days: Array<CalendarDay> = [];
  for (let d = start; d < until; d = new Date(d.getTime() + 864e5)) {
    const key = dayKey(d);
    const isBooked = booked.has(key);
    const isToday = key === today;
    days.push({
      key,
      date: d,
      month: d.getUTCFullYear() * 12 + d.getUTCMonth(),
      booked: isBooked,
      today: isToday,
      weekend: d.getUTCDay() === 0 || d.getUTCDay() === 6,
      label: `${longDayFormat.format(d)}${isToday ? ', heute' : ''}${
        isBooked ? ', belegt' : ''
      }`,
      weekday: weekdayFormat.format(d).replace('.', ''),
    });
  }
  return days;
}

function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

type DayState = 'available' | 'selected' | 'preview' | 'booked';

// Only primitive props, so a hover or selection change re-renders just the
// days whose state actually changed. Events are handled once on the listbox.
const Day = memo(function Day({
  index,
  label,
  weekday,
  dayOfMonth,
  state,
  today,
  weekend,
  tabbable,
}: {
  index: number;
  label: string;
  weekday: string;
  dayOfMonth: number;
  state: DayState;
  today: boolean;
  weekend: boolean;
  tabbable: boolean;
}) {
  return (
    <Box
      role="option"
      data-index={index}
      data-state={state}
      data-today={today || undefined}
      data-weekend={weekend || undefined}
      aria-selected={state === 'selected'}
      aria-disabled={state === 'booked' || undefined}
      aria-label={label}
      tabIndex={tabbable ? 0 : -1}
      css={dayStyles}
    >
      <span aria-hidden data-part="weekday">
        {weekday}
      </span>
      <span aria-hidden data-part="number">
        {dayOfMonth}
      </span>
      <span aria-hidden data-part="today" />
    </Box>
  );
});

function dayIndex(target: EventTarget) {
  const option = (target as Element).closest?.('[role=option]');
  const index = option?.getAttribute('data-index');
  return index == null ? null : Number(index);
}

export function AvailabilityCalendar({
  today,
  bookedDays,
  months,
}: {
  today: string;
  bookedDays: Array<string>;
  months: number;
}) {
  const days = useMemo(
    () => buildDays(today, months, new Set(bookedDays)),
    [today, months, bookedDays],
  );
  const monthGroups = useMemo(() => {
    const groups: Array<Array<number>> = [];
    days.forEach((d, i) => {
      if (i === 0 || d.month !== days[i - 1].month) {
        groups.push([]);
      }
      groups[groups.length - 1].push(i);
    });
    return groups;
  }, [days]);
  const isBooked = (i: number) => days[i].booked;

  const [selection, setSelection] = useState<Selection>(null);
  // Roving tabindex: the strip is a single Tab stop, and arrow keys move this.
  const [focused, setFocused] = useState(() =>
    Math.max(
      days.findIndex((d) => !d.booked),
      0,
    ),
  );
  // While exactly one day is picked, hovering/focusing another previews the
  // range a second pick would make. Not tracked otherwise — plain hover is CSS.
  const [preview, setPreview] = useState<number | null>(null);
  const choosingEnd = selection != null && selection.start === selection.end;

  const scroller = useRef<HTMLDivElement>(null);
  const moveFocus = useRef(false);

  const dayElement = (i: number) =>
    scroller.current?.querySelector<HTMLElement>(`[data-index="${i}"]`);

  useEffect(() => {
    if (!moveFocus.current) {
      return;
    }
    moveFocus.current = false;
    const el = dayElement(focused);
    el?.focus({preventScroll: true});
    el?.scrollIntoView({
      inline: 'nearest',
      block: 'nearest',
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  }, [focused]);

  const previewRange =
    choosingEnd && preview != null
      ? pickDay(selection, preview, isBooked)
      : null;

  const pick = (i: number) => {
    setSelection(pickDay(selection, i, isBooked));
    setPreview(null);
  };

  const focusDay = (i: number) => {
    moveFocus.current = true;
    setFocused(Math.min(Math.max(i, 0), days.length - 1));
  };

  const onClick = (event: MouseEvent) => {
    const i = dayIndex(event.target);
    if (i != null) {
      setFocused(i);
      pick(i);
    }
  };

  const onPreview = (event: MouseEvent | FocusEvent) => {
    if (!choosingEnd) {
      return;
    }
    const i = dayIndex(event.target);
    if (i != null) {
      setPreview(i);
    }
  };

  const onFocus = (event: FocusEvent) => {
    const i = dayIndex(event.target);
    if (i != null) {
      setFocused(i);
    }
    onPreview(event);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const i = dayIndex(event.target);
    if (i == null) {
      return;
    }
    const {month} = days[i];
    const monthStart = days.findIndex((d) => d.month === month);
    const nextMonthStart = days.findIndex((d) => d.month > month);
    const monthEnd = (nextMonthStart === -1 ? days.length : nextMonthStart) - 1;
    // The same day of the month `offset` months away, clamped to that month's
    // length (31 Jan → 28 Feb) and, for the first, partial month, to today.
    // Past either end of the calendar, the first/last day.
    const sameDayIn = (offset: number) => {
      const target = month + offset;
      const length = new Date(
        Date.UTC(Math.floor(target / 12), (target % 12) + 1, 0),
      ).getUTCDate();
      const dayOfMonth = Math.min(days[i].date.getUTCDate(), length);
      const index = days.findIndex(
        (d) => d.month === target && d.date.getUTCDate() >= dayOfMonth,
      );
      return index === -1 ? (offset > 0 ? days.length - 1 : 0) : index;
    };
    const moves: Record<string, () => number> = {
      ArrowRight: () => i + 1,
      ArrowLeft: () => i - 1,
      Home: () => monthStart,
      End: () => monthEnd,
      PageDown: () => sameDayIn(1),
      PageUp: () => sameDayIn(-1),
    };
    if (event.key in moves) {
      event.preventDefault();
      focusDay(moves[event.key]());
    } else if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      pick(i);
    } else if (event.key === 'Escape' && selection) {
      event.preventDefault();
      setSelection(null);
      setPreview(null);
    }
  };

  const scrollByMonth = (direction: 1 | -1) => {
    const el = scroller.current;
    if (!el) {
      return;
    }
    // Each month's first day is a scroll stop; find the next one past the
    // current position in the given direction.
    const offsets = monthGroups.map((group) => {
      const node = dayElement(group[0]);
      return node ? node.offsetLeft - el.offsetLeft : 0;
    });
    const target =
      direction === 1
        ? offsets.find((o) => o > el.scrollLeft + 1)
        : [...offsets].reverse().find((o) => o < el.scrollLeft - 1);
    el.scrollTo({
      left: target ?? (direction === 1 ? el.scrollWidth : 0),
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  };

  const stateOf = (i: number): DayState => {
    if (days[i].booked) {
      return 'booked';
    }
    if (selection && i >= selection.start && i <= selection.end) {
      return 'selected';
    }
    if (previewRange && i >= previewRange.start && i <= previewRange.end) {
      return 'preview';
    }
    return 'available';
  };

  const summary = selection
    ? selection.start === selection.end
      ? `Ausgewählt: ${shortDayFormat.format(days[selection.start].date)}`
      : `Ausgewählt: ${shortDayFormat.format(
          days[selection.start].date,
        )} – ${shortDayFormat.format(days[selection.end].date)} (${
          selection.end - selection.start + 1
        } Tage)`
    : 'Kein Zeitraum ausgewählt';

  return (
    <Stack gap="3" as="section" aria-labelledby="spuelmobil-availability">
      <Flex align="center" justify="space-between" gap="3" wrap="wrap">
        <Text
          as="h2"
          id="spuelmobil-availability"
          fontSize="xl"
          fontWeight="bold"
        >
          Verfügbarkeit
        </Text>
        <HStack gap="4" wrap="wrap">
          <Legend state="available" label="Verfügbar" />
          <Legend state="booked" label="Belegt" />
          <HStack gap="1">
            <IconButton
              aria-label="Vorheriger Monat"
              size="xs"
              variant="ghost"
              onClick={() => scrollByMonth(-1)}
            >
              <LuChevronLeft />
            </IconButton>
            <IconButton
              aria-label="Nächster Monat"
              size="xs"
              variant="ghost"
              onClick={() => scrollByMonth(1)}
            >
              <LuChevronRight />
            </IconButton>
          </HStack>
        </HStack>
      </Flex>

      <VisuallyHidden id="spuelmobil-instructions">
        Mit den Pfeiltasten zwischen Tagen wechseln, mit Bild auf und Bild ab
        zwischen Monaten. Mit Leertaste oder Enter den ersten und dann den
        letzten Tag des Zeitraums wählen. Escape hebt die Auswahl auf.
      </VisuallyHidden>
      <Box
        ref={scroller}
        role="listbox"
        aria-label="Verfügbarkeit des Spülmobils"
        aria-multiselectable="true"
        aria-orientation="horizontal"
        aria-describedby="spuelmobil-instructions"
        css={listboxStyles}
        onClick={onClick}
        onMouseOver={onPreview}
        onFocus={onFocus}
        onKeyDown={onKeyDown}
        onMouseLeave={() => setPreview(null)}
      >
        {monthGroups.map((group) => {
          const first = days[group[0]];
          const labelId = `spuelmobil-month-${first.key}`;
          return (
            <Box
              key={first.key}
              role="group"
              aria-labelledby={labelId}
              flexShrink={0}
            >
              <Text
                id={labelId}
                fontWeight="bold"
                mb="2"
                position="sticky"
                left="0"
                w="fit-content"
              >
                {monthFormat.format(first.date)}
              </Text>
              <Flex gap="1">
                {group.map((i) => (
                  <Day
                    key={days[i].key}
                    index={i}
                    label={days[i].label}
                    weekday={days[i].weekday}
                    dayOfMonth={days[i].date.getUTCDate()}
                    state={stateOf(i)}
                    today={days[i].today}
                    weekend={days[i].weekend}
                    tabbable={i === focused}
                  />
                ))}
              </Flex>
            </Box>
          );
        })}
      </Box>

      <Flex align="center" gap="3" minH="8" wrap="wrap">
        <Text aria-live="polite" fontWeight={selection ? 'bold' : undefined}>
          {summary}
        </Text>
        {selection && (
          <Button
            size="xs"
            variant="outline"
            onClick={() => {
              setSelection(null);
              focusDay(selection.start);
            }}
          >
            Auswahl aufheben
          </Button>
        )}
      </Flex>
    </Stack>
  );
}

function Legend({
  state,
  label,
}: {
  state: 'available' | 'booked';
  label: string;
}) {
  return (
    <HStack gap="1.5" fontSize="sm">
      <Box
        aria-hidden
        boxSize="4"
        borderRadius="sm"
        borderWidth="1px"
        {...(state === 'booked'
          ? {borderColor: 'offwhite.300', bgImage: HATCH}
          : {borderColor: 'offwhite.400'})}
      />
      <Text>{label}</Text>
    </HStack>
  );
}
