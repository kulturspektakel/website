import {and, inArray, isNotNull} from 'drizzle-orm';
import {db} from './db.server';
import {directusFiles} from './db/directus';
import {DirectusImage} from '../utils/directusImage';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function directusImages(
  ids: Array<string | null | undefined>,
): Promise<Record<string, DirectusImage>> {
  // Callers may pass ids that aren't uuids (null posters, ids scraped from
  // markdown). Filtered here rather than by comparing `id::text` in SQL, which
  // rules out the primary key index and scanned every Directus upload.
  const uuids = ids.filter((id): id is string => id != null && UUID.test(id));
  if (!uuids.length) {
    return {};
  }
  const rows = await db
    .select({
      id: directusFiles.id,
      width: directusFiles.width,
      height: directusFiles.height,
      copyright: directusFiles.copyright,
      title: directusFiles.title,
    })
    .from(directusFiles)
    .where(
      and(
        inArray(directusFiles.id, uuids),
        isNotNull(directusFiles.width),
        isNotNull(directusFiles.height),
      ),
    );
  const result: Record<string, DirectusImage> = {};
  for (const {width, height, ...image} of rows) {
    // Non-null: filtered above.
    result[image.id] = {...image, width: width!, height: height!};
  }
  return result;
}

export async function directusImage(id: string | null | undefined) {
  if (!id) {
    return null;
  }
  const images = await directusImages([id]);
  return images[id] || null;
}
