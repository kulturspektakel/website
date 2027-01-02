import {
  Heading,
  ListItem,
  Separator,
  Center,
  Spinner,
  ListRoot,
  Button,
} from '@chakra-ui/react';
import Event from '../components/events/Event';
import {Gallery} from 'react-photoswipe-gallery';
import DateString from '../components/DateString';
import Headline from '../components/Headline';
import {SegmentedControlOrSelect} from '../components/SegmentedControlOrSelect';
import {createFileRoute} from '@tanstack/react-router';
import {createServerFn, useServerFn} from '@tanstack/react-start';
import {EventType} from '../utils/enums';
import {useInfiniteQuery} from '@tanstack/react-query';
import {useState} from 'react';
import {seo} from '../utils/seo';
import {listEvents, withEventMedia} from '../server/eventQuery.server';
import {cachePublicly} from '../server/publicCache.server';

const loader = createServerFn()
  .validator(
    (cursor: {cursor?: string; eventType: EventType | 'ALL'}) => cursor,
  )
  .handler(async ({data}) => {
    cachePublicly();
    const res = await listEvents({
      eventType: data && data.eventType !== 'ALL' ? data.eventType : undefined,
      cursor: data?.cursor,
      limit: 10,
    });

    return withEventMedia(res, 20);
  });

const PAGE_SIZE = 10;

const EVENT_TYPE = [
  {value: 'ALL', label: 'Alle'},
  {value: EventType.Kulturspektakel, label: 'Kulturspektakel'},
  {value: EventType.Locker, label: 'Locker'},
  {value: EventType.Other, label: 'Weitere'},
];

export const Route = createFileRoute('/_main/events')({
  loader: async () => await loader({data: {eventType: 'ALL'}}),
  component: Events,
  head: () =>
    seo({
      title: 'Veranstaltungen',
      description: 'Alle Veranstaltungen des Kulturspektakel Gauting e.V.',
    }),
});

function Events() {
  const initialData = Route.useLoaderData();
  const [eventType, setEventType] = useState<EventType | 'ALL'>('ALL');

  const queryFn = useServerFn(loader);
  const {data, isFetchingNextPage, fetchNextPage, isFetching} =
    useInfiniteQuery({
      queryKey: ['events', eventType],
      queryFn: ({pageParam}) => queryFn({data: {eventType, cursor: pageParam}}),
      getNextPageParam: (lastPage) =>
        lastPage.length ? lastPage[lastPage.length - 1].id : undefined,
      initialPageParam: undefined as string | undefined,
      // The loader only fetched the unfiltered first page; other types must
      // fetch their own (a client-side filter of it would miss older events).
      initialData:
        eventType === 'ALL'
          ? {pages: [initialData], pageParams: [undefined]}
          : undefined,
    });

  const hasNextPage = data?.pages[data.pages.length - 1].length === PAGE_SIZE;

  return (
    <>
      <Heading as="h1" textAlign="center" size="3xl">
        Veranstaltungen
      </Heading>
      <SegmentedControlOrSelect
        mt="5"
        value={eventType}
        onValueChange={(e) => setEventType(e.value as EventType | 'ALL')}
        items={EVENT_TYPE}
      />
      <ListRoot as="ol" listStyleType="none" m="0" mt="12">
        <Gallery options={{loop: false}} withCaption>
          {data?.pages.flat().map((event, i) => (
            <ListItem key={event.id}>
              {i > 0 && <Separator width="60%" my="16" mx="auto" />}
              <Headline
                textAlign="center"
                mark={<DateString date={event.start} to={event.end} />}
                href={`/events/${event.id}`}
              >
                {event.name}
              </Headline>
              <Event event={event} />
            </ListItem>
          ))}
        </Gallery>
      </ListRoot>
      {isFetching && !isFetchingNextPage && (
        <Center>
          <Spinner />
        </Center>
      )}
      {hasNextPage && (
        <Center py="16">
          <Button loading={isFetchingNextPage} onClick={() => fetchNextPage()}>
            mehr laden
          </Button>
        </Center>
      )}
    </>
  );
}
