import {FaChevronDown, FaChevronLeft} from 'react-icons/fa6';
import {
  Stack,
  Heading,
  IconButton,
  Flex,
  Link as ChakraLink,
  Spinner,
  Center,
  Menu,
} from '@chakra-ui/react';
import Search from '../components/lineup/Search';
import {Suspense} from 'react';
import {Tooltip} from '../components/chakra-snippets/tooltip';

import {Alert, AlertProps} from '../components/chakra-snippets/alert';
import {
  createFileRoute,
  Link,
  Outlet,
  useLoaderData,
  useMatch,
} from '@tanstack/react-router';
import {useSuspenseQuery} from '@tanstack/react-query';
import {createServerFn, useServerFn} from '@tanstack/react-start';
import {desc} from 'drizzle-orm';
import {db} from '../server/db.server';
import {event} from '../server/db/schema';
import {lineupPublished} from '../server/eventQuery.server';
import {cachePublicly} from '../server/publicCache.server';

const lineups = createServerFn().handler(async () => {
  cachePublicly();
  const lineups = await db
    .select({id: event.id, name: event.name, start: event.start})
    .from(event)
    .where(lineupPublished())
    .orderBy(desc(event.start));

  return {
    lineups,
  };
});

export const Route = createFileRoute('/_main/lineup')({
  component: Lineup,
});

function Lineup() {
  const {event} = useLoaderData({from: '/_main'});
  const matchYear = useMatch({from: '/_main/lineup/$year', shouldThrow: false});
  const matchSlug = useMatch({
    from: '/_main/lineup/$year_/$slug',
    shouldThrow: false,
  });
  const year = matchYear?.params.year ?? matchSlug?.params.year;
  const slug = matchSlug?.params.slug;

  const bookingAlert =
    (event.bandApplicationStart &&
      event.bandApplicationEnd &&
      event.bandApplicationStart.getTime() < Date.now() &&
      event.bandApplicationEnd.getTime() > Date.now()) ||
    (event.djApplicationStart &&
      event.djApplicationEnd &&
      event.djApplicationStart.getTime() < Date.now() &&
      event.djApplicationEnd.getTime() > Date.now());

  return (
    <>
      <Stack
        direction={['column', 'row']}
        justifyContent="space-between"
        align={['start', 'center']}
      >
        <Flex alignItems="center" position="relative">
          {slug != null && (
            <Tooltip
              content={`Zum Lineup ${year}`}
              positioning={{placement: 'top-start'}}
            >
              <IconButton
                aria-label={`Zum Lineup ${year} zurückkehren`}
                size="2xs"
                rounded="full"
                me="1.5"
                mt="-1.5"
                left="0"
                asChild
              >
                <Link to="/lineup/$year" params={{year: year!}}>
                  <FaChevronLeft />
                </Link>
              </IconButton>
            </Tooltip>
          )}
          <Heading as="h1" size="3xl" display="inline">
            Lineup
            {year && <>&nbsp;{year}</>}
          </Heading>
          {slug == null && (
            <Menu.Root
              positioning={{placement: 'bottom-end'}}
              defaultHighlightedValue={year}
            >
              <Menu.Trigger asChild>
                <IconButton
                  aria-label="Jahr auswählen"
                  size="2xs"
                  ml="1.5"
                  mt="-1.5"
                  rounded="full"
                >
                  <FaChevronDown />
                </IconButton>
              </Menu.Trigger>
              <Menu.Positioner>
                <Menu.Content>
                  <Suspense
                    fallback={
                      <Center my="10">
                        <Spinner />
                      </Center>
                    }
                  >
                    <MenuItems />
                  </Suspense>
                </Menu.Content>
              </Menu.Positioner>
            </Menu.Root>
          )}
        </Flex>
        {bookingAlert && <BookingAlert display={['flex', 'none']} />}
        <Search w={['100%', 'auto']} />
      </Stack>
      {bookingAlert && <BookingAlert display={['none', 'flex']} mt="4" />}
      <Outlet />
    </>
  );
}

function MenuItems() {
  const fetchLineups = useServerFn(lineups);
  const {data} = useSuspenseQuery({
    queryKey: ['lineups'],
    queryFn: fetchLineups,
  });
  return (
    <>
      {data.lineups.map((node) => (
        <Menu.Item
          asChild
          key={node.id}
          value={String(node.start.getFullYear())}
        >
          <Link
            to="/lineup/$year"
            params={{year: String(node.start.getFullYear())}}
          >
            {node.name}
          </Link>
        </Menu.Item>
      ))}
    </>
  );
}

function BookingAlert(props: AlertProps) {
  return (
    <Alert title="Jetzt bewerben" status="info" {...props}>
      Die Bewerbungsphase für das nächste Kulturspektakel läuft aktuell und ihr
      könnt euch jetzt für einen Auftritt bei uns{' '}
      <ChakraLink asChild>
        <Link to="/booking">bewerben</Link>
      </ChakraLink>
      .
    </Alert>
  );
}
