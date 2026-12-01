import {createFileRoute} from '@tanstack/react-router';
import {createServerFn} from '@tanstack/react-start';
import {addMonths, format} from 'date-fns';
import {tz} from '@date-fns/tz';
import {RequestForm} from '../components/spuelmobil/RequestForm';
import {seo} from '../utils/seo';
import {parseItemsParam} from '../utils/verleih';
import {timeZone} from '../utils/dateUtils';
import {
  fetchSpuelmobilCalendar,
  spuelmobilBookedDays,
} from '../server/spuelmobilCalendar.server';

const MONTHS = 18;
const inBerlin = {in: tz(timeZone)};

// Booked days in the window the calendar shows, from the rental calendar.
const spuelmobilAvailability = createServerFn().handler(async () => {
  const now = new Date();
  const today = format(now, 'yyyy-MM-dd', inBerlin);
  const until = format(
    addMonths(now, MONTHS, inBerlin),
    'yyyy-MM-dd',
    inBerlin,
  );
  return {
    today,
    bookedDays: spuelmobilBookedDays(
      await fetchSpuelmobilCalendar(),
      today,
      until,
    ),
  };
});

// The rental request form (Spülmobil, Zelte, …), linked from the Directus
// page at /verleih — which /spülmobil and /spuelmobil redirect to.
export const Route = createFileRoute('/_main/verleih_/anfrage')({
  component: AnfrageRoute,
  // `?items=spuelmobil,zelte` pre-selects what's asked for, e.g. for a link
  // from the Spülmobil section of /verleih. Kept as that comma string (just
  // cleaned of unknown values) rather than an array, which the router would
  // rewrite in the address bar as JSON: `?items=%5B%22spuelmobil%22%5D`.
  validateSearch: (search: Record<string, unknown>): {items?: string} => {
    const items = parseItemsParam(search.items);
    return {items: items.length ? items.join(',') : undefined};
  },
  loader: () => spuelmobilAvailability(),
  head: () =>
    seo({
      title: 'Verleih anfragen',
      description:
        'Spülmobil, Zelte und mehr beim Kulturspektakel Gauting ausleihen.',
    }),
});

function AnfrageRoute() {
  const {today, bookedDays} = Route.useLoaderData();
  const {items} = Route.useSearch();
  return (
    <RequestForm
      initialItems={parseItemsParam(items)}
      today={today}
      bookedDays={bookedDays}
      months={MONTHS}
    />
  );
}
