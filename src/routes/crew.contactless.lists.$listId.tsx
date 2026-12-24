import {
  createFileRoute,
  Link,
  notFound,
  Outlet,
  useMatchRoute,
} from '@tanstack/react-router';
import {Box, Heading, HStack, IconButton, Tabs} from '@chakra-ui/react';
import {
  queryOptions,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query';
import {useState} from 'react';
import {FaChevronLeft} from 'react-icons/fa6';
import {LuPencil} from 'react-icons/lu';
import {asc, eq} from 'drizzle-orm';
import {createServerFn} from '@tanstack/react-start';
import {db} from '../server/db.server';
import {product, productList} from '../server/db/schema';
import {crewAuth} from '../server/crewAuth';
import {seo} from '../utils/seo';
import {productListsQuery} from './crew.contactless.lists';
import {BudeDialog} from '../components/produkte/BudeDialog';

// A bude: its header (name, edit) and a tab per sub-route — the products
// (index) and the sales statistics.

const getProductList = createServerFn()
  .middleware([crewAuth])
  .validator((listId: string) => listId)
  .handler(async ({data: listId}) => {
    const id = Number(listId);
    if (!Number.isInteger(id)) {
      throw notFound();
    }
    const list = await db.query.productList.findFirst({
      where: eq(productList.id, id),
      columns: {id: true, name: true, emoji: true, active: true},
      with: {
        products: {
          orderBy: asc(product.order),
          columns: {
            id: true,
            name: true,
            price: true,
            order: true,
            requiresDeposit: true,
            diet: true,
            minimumAge: true,
          },
          with: {
            additiveLinks: {
              columns: {},
              with: {
                productAdditive: {columns: {id: true, displayName: true}},
              },
            },
          },
        },
      },
    });
    if (!list) {
      throw notFound();
    }
    // Each product with its additives rather than the link rows.
    const {products, ...rest} = list;
    return {
      ...rest,
      products: products.map(({additiveLinks: links, ...p}) => ({
        ...p,
        additives: links.map((link) => link.productAdditive),
      })),
    };
  });

export type ListData = Awaited<ReturnType<typeof getProductList>>;

export const productListQuery = (listId: string) =>
  queryOptions({
    queryKey: ['productList', listId],
    queryFn: () => getProductList({data: listId}),
  });

/** Refetch the bude after it or its products were edited. */
export function useRefreshProductList(listId: string) {
  const queryClient = useQueryClient();
  return async () => {
    await queryClient.invalidateQueries({
      queryKey: productListQuery(listId).queryKey,
    });
    // The bude's updatedAt/editor changed too, so refresh the overview list.
    // refetchType 'all' is needed because the overview query is inactive while
    // we're on the detail page, and refetchOnMount is disabled globally.
    await queryClient.invalidateQueries({
      queryKey: productListsQuery.queryKey,
      refetchType: 'all',
    });
  };
}

export const Route = createFileRoute('/crew/contactless/lists/$listId')({
  component: ProductListLayout,
  loader: ({params, context}) =>
    context.queryClient.ensureQueryData(productListQuery(params.listId)),
  head: ({loaderData}) =>
    seo({
      title: loaderData
        ? `${loaderData.emoji ? `${loaderData.emoji} ` : ''}${loaderData.name}`
        : 'Produkte',
    }),
});

/**
 * The bude, for this layout and its sub-routes. The loader fills the cache on
 * client navigations; after SSR the client cache starts empty (there's no
 * query dehydration), so it's seeded from the dehydrated loader data instead
 * of suspending and fetching again.
 */
export function useProductList(listId: string) {
  return useSuspenseQuery({
    ...productListQuery(listId),
    initialData: Route.useLoaderData(),
  }).data;
}

const STATS_TAB = 'statistik';
const PRODUCTS_TAB = 'produkte';

function ProductListLayout() {
  const {listId} = Route.useParams();
  const refresh = useRefreshProductList(listId);
  const [budeEditOpen, setBudeEditOpen] = useState(false);
  const matchRoute = useMatchRoute();

  const list = useProductList(listId);

  const tab = matchRoute({
    to: '/crew/contactless/lists/$listId/stats',
    params: {listId},
  })
    ? STATS_TAB
    : PRODUCTS_TAB;

  return (
    <Box>
      <HStack gap="2" align="center" mb="4">
        <IconButton asChild aria-label="Zurück" variant="ghost" size="sm">
          <Link to="/crew/contactless/lists">
            <FaChevronLeft />
          </Link>
        </IconButton>
        <Heading size="2xl" flex="1">
          {list.emoji ? `${list.emoji} ` : ''}
          {list.name}
        </Heading>
        <IconButton
          aria-label="Bude bearbeiten"
          borderRadius="full"
          size="sm"
          onClick={() => setBudeEditOpen(true)}
        >
          <LuPencil />
        </IconButton>
      </HStack>

      {/* The tabs are links, so each is a URL and the products route's
          unsaved-changes blocker still guards leaving it. */}
      <Tabs.Root value={tab} variant="line" mb="6">
        <Tabs.List>
          <Tabs.Trigger value={PRODUCTS_TAB} asChild>
            <Link to="/crew/contactless/lists/$listId" params={{listId}}>
              Produkte
            </Link>
          </Tabs.Trigger>
          <Tabs.Trigger value={STATS_TAB} asChild>
            <Link
              to="/crew/contactless/lists/$listId/stats"
              params={{listId}}
            >
              Statistik
            </Link>
          </Tabs.Trigger>
        </Tabs.List>
      </Tabs.Root>

      <Outlet />

      <BudeDialog
        open={budeEditOpen}
        list={list}
        onClose={() => setBudeEditOpen(false)}
        onSaved={async () => {
          await refresh();
          setBudeEditOpen(false);
        }}
      />
    </Box>
  );
}
