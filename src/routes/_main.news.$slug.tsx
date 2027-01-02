import Article from '../components/news/Article';
import {createFileRoute, notFound} from '@tanstack/react-router';
import {markdownToTxt} from 'markdown-to-txt';
import {seo} from '../utils/seo';
import {createServerFn} from '@tanstack/react-start';
import {eq} from 'drizzle-orm';
import {db} from '../server/db.server';
import {news} from '../server/db/schema';
import {markdownText} from '../server/markdownText.server';
import {cachePublicly} from '../server/publicCache.server';

const loader = createServerFn()
  .validator((slug: string) => slug)
  .handler(async ({data: slug}) => {
    cachePublicly();
    const data = await db.query.news.findFirst({
      where: eq(news.slug, slug),
      columns: {title: true, content: true, slug: true, createdAt: true},
    });

    if (!data) {
      throw notFound();
    }

    const content = await markdownText(data.content);
    return {
      ...data,
      content,
      // Here rather than in `head`, so the converter stays out of the client bundle.
      metaDescription: markdownToTxt(content.markdown),
    };
  });

export const Route = createFileRoute('/_main/news/$slug')({
  component: News,
  loader: async ({params}) => await loader({data: params.slug}),
  head: ({loaderData}) =>
    loaderData
      ? seo({
          imageId: loaderData?.content.images[0]?.id,
          description: loaderData.metaDescription,
          title: loaderData.title,
        })
      : {},
});

function News() {
  const data = Route.useLoaderData();
  return <Article data={data} />;
}
