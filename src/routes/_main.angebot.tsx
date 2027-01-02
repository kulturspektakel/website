import {Text, Heading, List, VStack} from '@chakra-ui/react';
import Page from '../components/Page';
import LinkButton from '../components/LinkButton';
import {createFileRoute} from '@tanstack/react-router';
import {createServerFn} from '@tanstack/react-start';
import {eq} from 'drizzle-orm';
import {db} from '../server/db.server';
import {productList} from '../server/db/schema';
import {multiPage} from '../server/markdownText.server';
import {seo} from '../utils/seo';
import {cachePublicly} from '../server/publicCache.server';

const loader = createServerFn().handler(async () => {
  cachePublicly();
  const [pages, productLists] = await Promise.all([
    multiPage([
      'speisen-getraenke',
      'sport',
      'kinderkult',
      'workshops',
    ] as const),
    db
      .select({
        id: productList.id,
        name: productList.name,
        emoji: productList.emoji,
        description: productList.description,
      })
      .from(productList)
      .where(eq(productList.active, true)),
  ]);

  return {
    ...pages,
    productLists,
  };
});

export const Route = createFileRoute('/_main/angebot')({
  component: Angebot,
  loader: async () => await loader(),
  head: () =>
    seo({
      title: 'Angebot & Programm',
      description:
        'Essens- und Getränkeangebot, Workshops, Sportturniere und Kinderprogramm',
    }),
});

function Angebot() {
  const data = Route.useLoaderData();

  return (
    <VStack gap="10">
      {data['speisen-getraenke'] && (
        <Page {...data['speisen-getraenke']} centered />
      )}
      <List.Root columnGap="5" columnCount={[1, 2, 3]} m="0" display="block">
        {data.productLists.map((list) => (
          <List.Item
            key={list.id}
            listStyleType="none"
            textAlign="center"
            breakInside="avoid-column"
            mb="5"
          >
            <Text fontSize="lg">{list.emoji}</Text>
            <Heading size="lg">{list.name}</Heading>
            {list.description && (
              <Text mt="1" hyphens="auto">
                {list.description}
              </Text>
            )}
          </List.Item>
        ))}
      </List.Root>
      <LinkButton linkOptions={{to: '/speisekarte'}}>
        vollständige Speisekarte
      </LinkButton>
      {data.workshops && <Page headingLevel={2} {...data.workshops} centered />}
      {data.sport && <Page headingLevel={2} {...data.sport} centered />}
      {data.kinderkult && (
        <Page headingLevel={2} {...data.kinderkult} centered />
      )}
    </VStack>
  );
}
