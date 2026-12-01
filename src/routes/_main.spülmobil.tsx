import {createFileRoute, notFound} from '@tanstack/react-router';
import {createServerFn} from '@tanstack/react-start';
import {Stack} from '@chakra-ui/react';
import {addMonths, format} from 'date-fns';
import {tz} from '@date-fns/tz';
import Page from '../components/Page';
import {RequestForm} from '../components/spuelmobil/RequestForm';
import {seo} from '../utils/seo';
import {timeZone} from '../utils/dateUtils';
import {pageLoader} from '../server/pageLoader';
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

// Static route — takes precedence over `_main.$slug`, so it renders the same
// Directus page, with the request form and its availability calendar below.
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
      <RequestForm
        today={availability.today}
        bookedDays={availability.bookedDays}
        months={MONTHS}
      />
    </Stack>
  );
}
