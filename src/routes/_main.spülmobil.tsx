import {createFileRoute, notFound} from '@tanstack/react-router';
import {createServerFn} from '@tanstack/react-start';
import {Stack} from '@chakra-ui/react';
import {
  addDays,
  addMonths,
  eachDayOfInterval,
  format,
  startOfDay,
} from 'date-fns';
import {tz} from '@date-fns/tz';
import Page from '../components/Page';
import {AvailabilityCalendar} from '../components/spuelmobil/AvailabilityCalendar';
import {seo} from '../utils/seo';
import {timeZone} from '../utils/dateUtils';
import {pageLoader} from '../server/pageLoader';

const MONTHS = 12;
const inBerlin = {in: tz(timeZone)};

type Booking = {start: Date; end: Date};

// Placeholder until the Spülmobil Google Calendar exists — fetch its ICS feed
// here the way /infos does. `end` is exclusive (like ICS DTEND), so an all-day
// booking for one day runs from that day's midnight to the next.
function fakeBookings(now: Date): Array<Booking> {
  const today = startOfDay(now, inBerlin);
  return [
    [2, 2],
    [9, 1],
    [16, 4],
    [37, 3],
    [51, 2],
    [86, 7],
    [128, 1],
    [149, 3],
    [210, 5],
    [300, 2],
  ].map(([offset, length]) => ({
    start: addDays(today, offset, inBerlin),
    end: addDays(today, offset + length, inBerlin),
  }));
}

// Only the booked calendar days leave the server — never what a booking is
// for or who made it.
const spuelmobilAvailability = createServerFn().handler(async () => {
  const now = new Date();
  const until = addMonths(now, MONTHS, inBerlin);
  const bookedDays = new Set<string>();
  for (const {start, end} of fakeBookings(now)) {
    if (end <= now || start >= until) {
      continue;
    }
    // A booking that ends at midnight doesn't touch the following day.
    const last = new Date(end.getTime() - 1);
    for (const day of eachDayOfInterval({start, end: last}, inBerlin)) {
      bookedDays.add(format(day, 'yyyy-MM-dd', inBerlin));
    }
  }
  return {
    today: format(now, 'yyyy-MM-dd', inBerlin),
    bookedDays: [...bookedDays].sort(),
  };
});

// Static route — takes precedence over `_main.$slug`, so it renders the same
// Directus page with the availability calendar below it.
export const Route = createFileRoute('/_main/spülmobil')({
  component: SpuelmobilRoute,
  loader: async () => {
    const [data, availability] = await Promise.all([
      pageLoader({data: 'spülmobil'}),
      spuelmobilAvailability(),
    ]);
    if (!data) {
      throw notFound();
    }
    return {...data, availability};
  },
  head: ({loaderData}) =>
    loaderData
      ? seo({
          title: loaderData.title,
          description: loaderData.content?.markdown,
        })
      : {},
});

function SpuelmobilRoute() {
  const {availability, ...page} = Route.useLoaderData();
  return (
    <Stack gap="8" w="100%">
      <Page {...page} />
      <AvailabilityCalendar
        today={availability.today}
        bookedDays={availability.bookedDays}
        months={MONTHS}
      />
    </Stack>
  );
}
