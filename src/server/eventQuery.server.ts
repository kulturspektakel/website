import {
  and,
  desc,
  eq,
  exists,
  isNull,
  lte,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type {EventType} from '../utils/enums';
import {db} from './db.server';
import {bandPlaying, event} from './db/schema';
import {directusImages} from './directusImage.server';
import {immichAlbumAssets} from './immich.server';
import {markdownText} from './markdownText.server';
import {imageIDsFromMarkdown, type Markdown} from '../utils/markdownText';
import type {DirectusImage} from '../utils/directusImage';

// What an event card shows: the event and the names of the bands that played.
const eventColumns = {
  id: true,
  name: true,
  description: true,
  location: true,
  start: true,
  end: true,
  poster: true,
  eventType: true,
  lineupAnnouncementTime: true,
  immichAlbumShareUrl: true,
} as const;

const withBandNames = {bandPlayings: {columns: {name: true}}} as const;

// One page of events, newest first. `cursor` is the id of the last event of the
// previous page; ties on `start` are broken by id so no event is skipped or
// repeated across pages.
export async function listEvents({
  eventType,
  cursor,
  limit,
}: {
  eventType?: EventType;
  cursor?: string;
  limit: number;
}) {
  return db.query.event.findMany({
    columns: eventColumns,
    with: withBandNames,
    where: (e) => {
      const conditions: SQL[] = [];
      if (eventType) {
        conditions.push(eq(e.eventType, eventType));
      }
      if (cursor) {
        conditions.push(
          sql`(${e.start}, ${e.id}) < (select "start", "id" from ${event} where "id" = ${cursor})`,
        );
      }
      return and(...conditions);
    },
    orderBy: [desc(event.start), desc(event.id)],
    limit,
  });
}

export async function findEvent(id: string) {
  return db.query.event.findFirst({
    columns: {...eventColumns, latitude: true, longitude: true},
    with: withBandNames,
    where: eq(event.id, id),
  });
}

// Festivals whose lineup is out: it has bands, and its announcement time (if
// any) has passed.
export const lineupPublished = () =>
  and(
    eq(event.eventType, 'Kulturspektakel'),
    exists(
      db
        .select({id: bandPlaying.id})
        .from(bandPlaying)
        .where(eq(bandPlaying.eventId, event.id)),
    ),
    or(
      lte(event.lineupAnnouncementTime, new Date()),
      isNull(event.lineupAnnouncementTime),
    ),
  );

/**
 * What an event card needs on top of the row: the lineup only once announced,
 * the description as markdown with its images, the poster image and the Immich
 * album. All posters and description images are resolved in one query, and the
 * Immich lookups run in parallel with it.
 */
export async function withEventMedia<
  E extends {
    description: string | null;
    poster: string | null;
    immichAlbumShareUrl: string | null;
    lineupAnnouncementTime: Date | null;
    bandPlayings: unknown[];
  },
>(events: E[], immichLimit?: number) {
  const now = new Date();
  const [images, immich] = await Promise.all([
    directusImages(
      events.flatMap((e) => [e.poster, ...imageIDsFromMarkdown(e.description)]),
    ),
    Promise.all(
      events.map((e) =>
        e.immichAlbumShareUrl
          ? immichAlbumAssets(e.immichAlbumShareUrl, immichLimit)
          : null,
      ),
    ),
  ]);
  return Promise.all(
    events.map(
      async (
        e,
        i,
      ): Promise<
        Omit<E, 'description' | 'poster'> & {
          description: Markdown | null;
          poster: DirectusImage | null;
          immich: Awaited<ReturnType<typeof immichAlbumAssets>>;
        }
      > => ({
        ...e,
        bandPlayings:
          !e.lineupAnnouncementTime || e.lineupAnnouncementTime <= now
            ? e.bandPlayings
            : [],
        description: e.description
          ? await markdownText(e.description, images)
          : null,
        poster: (e.poster && images[e.poster]) || null,
        immich: immich[i],
      }),
    ),
  );
}
