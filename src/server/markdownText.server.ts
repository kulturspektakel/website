import {inArray} from 'drizzle-orm';
import {DirectusImage} from '../utils/directusImage';
import {db} from './db.server';
import {page} from './db/schema';
import {directusImages} from './directusImage.server';
import {
  imageIDsFromMarkdown,
  markdownCDNUrls,
  Markdown,
} from '../utils/markdownText';

// The columns of a `Page` the site renders.
export const pageColumns = {
  slug: true,
  title: true,
  content: true,
  left: true,
  right: true,
  bottom: true,
} as const;

export async function markdownText(
  text: string,
  imageMap?: Record<string, DirectusImage>,
) {
  const markdown = markdownCDNUrls(text);
  const imageIDs = imageIDsFromMarkdown(markdown);
  let images: Array<DirectusImage> = [];
  if (imageMap) {
    for (const id of imageIDs) {
      if (id in imageMap) {
        images.push(imageMap[id]);
      } else {
        // The map was built from these same ids, so a miss means the file is
        // gone (or has no dimensions); querying it again can't find it.
        console.warn(`Image with ID ${id} not found in imageMap`);
      }
    }
  } else {
    images = Object.values(await directusImages(imageIDs));
  }

  return {
    images,
    markdown,
  };
}

export async function markdownPages<
  T extends {
    content: string | null;
    left?: string | null;
    right?: string | null;
    bottom?: string | null;
  },
>(
  pages: Array<T>,
): Promise<
  Array<
    Omit<T, 'content' | 'left' | 'right' | 'bottom'> & {
      content?: Markdown;
    } & ('left' extends keyof T ? {left?: Markdown} : {}) &
      ('right' extends keyof T ? {right?: Markdown} : {}) &
      ('bottom' extends keyof T ? {bottom?: Markdown} : {})
  >
> {
  const imageMap = await directusImages(
    imageIDsFromMarkdown(
      ...pages.flatMap((n) => [n.content, n.left, n.right, n.bottom]),
    ),
  );

  return Promise.all(
    pages.map(async ({content, left, right, bottom, ...page}, i) => {
      const result: any = {
        ...page,
        content: content ? await markdownText(content, imageMap) : undefined,
      };

      if ('left' in pages[i] && left != null) {
        result.left = await markdownText(left, imageMap);
      }

      if ('right' in pages[i] && right != null) {
        result.right = await markdownText(right, imageMap);
      }

      if ('bottom' in pages[i] && bottom != null) {
        result.bottom = await markdownText(bottom, imageMap);
      }

      return result;
    }),
  );
}

export async function multiPage<T extends string>(pages: T[]) {
  const data = await db.query.page.findMany({
    where: inArray(page.slug, pages),
    columns: pageColumns,
  });

  const mdPages = await markdownPages(data);

  return mdPages.reduce(
    (acc, page) => {
      acc[page.slug as T] = page;
      return acc;
    },
    {} as Record<T, (typeof mdPages)[number]>,
  );
}
