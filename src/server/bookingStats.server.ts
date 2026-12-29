import {
  and,
  desc,
  eq,
  exists,
  inArray,
  ne,
  sql,
  type AnyColumn,
  type SQL,
} from 'drizzle-orm';
import {db} from './db.server';
import {
  bandApplication,
  bandApplicationRating,
  bandPlaying,
  event,
  viewer,
} from './db/schema';
import {DISTANCE_BOUNDS, type ApplicantKind} from '../utils/bookingLabels';
import {EventType, GenreCategory} from '../utils/enums';

/**
 * Festivals that got applications, newest first: the ones to pick from,
 * including the one whose applications are still coming in.
 */
export function bookingEvents() {
  return db
    .select({
      id: event.id,
      name: event.name,
      start: event.start,
      end: event.end,
    })
    .from(event)
    .innerJoin(bandApplication, eq(bandApplication.eventId, event.id))
    .where(eq(event.eventType, EventType.Kulturspektakel))
    .groupBy(event.id)
    .orderBy(desc(event.start));
}

/** Which applications the stats are over: the festivals' and of which kind. */
export type ApplicationFilter = {eventIds: string[]; kind: ApplicantKind};

/**
 * The kind as a condition on the column that tells DJs from bands (`dj`
 * being its value for DJs); none for both kinds.
 */
const byKind = (kind: ApplicantKind, column: AnyColumn, dj: string) =>
  kind === 'all' ? undefined : (kind === 'djs' ? eq : ne)(column, dj);

/** The filter as a condition on `BandApplication`. */
const picked = ({eventIds, kind}: ApplicationFilter) =>
  and(
    inArray(bandApplication.eventId, eventIds),
    byKind(kind, bandApplication.genreCategory, GenreCategory.DJ),
  );

/**
 * The picked applications, one row each, with what the stats are
 * cut by: the booking team's average rating, and
 * whether the band ended up in the lineup (`booked`: a `BandPlaying` of the
 * same festival with the same normalized name, as applications aren't linked
 * to the lineup).
 */
function applications(f: ApplicationFilter) {
  return db
    .select({
      eventId: bandApplication.eventId,
      genreCategory: bandApplication.genreCategory,
      repertoire: bandApplication.repertoire,
      previouslyPlayed: bandApplication.hasPreviouslyPlayed,
      heardAbout: bandApplication.heardAboutBookingFrom,
      distance: bandApplication.distance,
      artists: bandApplication.numberOfArtists,
      nonMale: bandApplication.numberOfNonMaleArtists,
      rating: sql<number | null>`avg(${bandApplicationRating.rating})`.as(
        'rating',
      ),
      booked: exists(
        db
          .select({one: sql`1`})
          .from(bandPlaying)
          .where(
            and(
              eq(bandPlaying.eventId, bandApplication.eventId),
              eq(bandPlaying.normalizedName, bandApplication.normalizedName),
            ),
          ),
      ).as('booked'),
    })
    .from(bandApplication)
    .leftJoin(
      bandApplicationRating,
      eq(bandApplicationRating.bandApplicationId, bandApplication.id),
    )
    .where(picked(f))
    .groupBy(bandApplication.id)
    .as('a');
}

type Applications = ReturnType<typeof applications>;

/**
 * What the applications are sliced by, each as the column (or bucket) its
 * key is read from. A null key is "keine Angabe".
 */
const DIMENSIONS = {
  genre: (a: Applications) => sql`${a.genreCategory}::text`,
  repertoire: (a: Applications) => sql`${a.repertoire}::text`,
  previouslyPlayed: (a: Applications) => sql`${a.previouslyPlayed}::text`,
  heardAbout: (a: Applications) => sql`${a.heardAbout}::text`,
  // The index of the first bound it's within, as text like the others. The
  // bounds are inlined: as parameters, the grouped-by expression would get
  // new ones and no longer match the selected one.
  distance: (a: Applications) =>
    sql`(case ${sql.join(
      DISTANCE_BOUNDS.map(
        (bound, i) =>
          sql`when ${a.distance} < ${sql.raw(String(bound))} then '${sql.raw(String(i))}'`,
      ),
      sql` `,
    )} when ${a.distance} is not null then '${sql.raw(String(DISTANCE_BOUNDS.length))}' end)`,
  rating: (a: Applications) => sql`round(${a.rating})::int::text`,
} satisfies Record<string, (a: Applications) => SQL>;

export type Dimension = keyof typeof DIMENSIONS;

/** What every slice and festival is counted by. */
const counts = (a: Applications) => ({
  applications: sql<number>`count(*)`.mapWith(Number),
  /** The average of the rated applications' average ratings, 1–4. */
  rating: sql<number | null>`avg(${a.rating})`.mapWith((v) =>
    v == null ? null : Number(v),
  ),
  booked: sql<number>`count(*) filter (where ${a.booked})`.mapWith(Number),
});

/**
 * Per festival and slice of each dimension: the applications, their average
 * rating, and how many were booked.
 */
export async function slices(f: ApplicationFilter) {
  const a = applications(f);
  const entries = await Promise.all(
    (Object.keys(DIMENSIONS) as Dimension[]).map(async (dimension) => {
      const key = DIMENSIONS[dimension](a);
      const rows = await db
        .select({
          eventId: a.eventId,
          key: sql<string | null>`${key}`,
          ...counts(a),
        })
        .from(a)
        .groupBy(a.eventId, key);
      return [dimension, rows] as const;
    }),
  );
  return Object.fromEntries(entries) as Record<
    Dimension,
    (typeof entries)[number][1]
  >;
}

/**
 * Per festival: the counts over all its applications, plus DJs among them,
 * the median distance, and over the applications that said both their band
 * members and how many of them aren't male: those members, and the bands
 * (`sizedBands`) and those without a male member (`nonMaleBands`).
 */
export function overview(f: ApplicationFilter) {
  const a = applications(f);
  const sized = sql`${a.artists} > 0 and ${a.nonMale} is not null`;
  return db
    .select({
      eventId: a.eventId,
      ...counts(a),
      djs: sql<number>`count(*) filter (where ${a.genreCategory} = ${GenreCategory.DJ})`.mapWith(
        Number,
      ),
      medianDistance: sql<
        number | null
      >`percentile_cont(0.5) within group (order by ${a.distance})`.mapWith(
        (v) => (v == null ? null : Number(v)),
      ),
      artists:
        sql<number>`coalesce(sum(${a.artists}) filter (where ${sized}), 0)`.mapWith(
          Number,
        ),
      nonMale:
        sql<number>`coalesce(sum(${a.nonMale}) filter (where ${sized}), 0)`.mapWith(
          Number,
        ),
      sizedBands: sql<number>`count(*) filter (where ${sized})`.mapWith(Number),
      nonMaleBands:
        sql<number>`count(*) filter (where ${sized} and ${a.nonMale} = ${a.artists})`.mapWith(
          Number,
        ),
    })
    .from(a)
    .groupBy(a.eventId);
}

/** The line-up's area DJs play in. */
const DJ_AREA_ID = 'dj';

/**
 * Per festival, how many acts of the filter's kind are in its line-up (DJs
 * being the ones in the DJ area), whether they applied or not.
 */
export function lineup({eventIds, kind}: ApplicationFilter) {
  return db
    .select({
      eventId: bandPlaying.eventId,
      acts: sql<number>`count(*)`.mapWith(Number),
    })
    .from(bandPlaying)
    .where(
      and(
        inArray(bandPlaying.eventId, eventIds),
        byKind(kind, bandPlaying.areaId, DJ_AREA_ID),
      ),
    )
    .groupBy(bandPlaying.eventId);
}

/**
 * Applications per festival and week before its deadline (0: the last seven
 * days up to it, negative: after it), to add up into how they came in.
 * `nowWeek`: the week before the deadline it is now, for a festival whose
 * deadline is still ahead (null otherwise), so its curve stops at today.
 */
export function applicationWeeks(f: ApplicationFilter) {
  const deadline = sql`coalesce(${event.bandApplicationEnd}, max(${bandApplication.createdAt}) over (partition by ${event.id}))`;
  const weeks = (at: SQL) =>
    sql`floor(extract(epoch from (${deadline} - ${at})) / 604800)::int`;
  const sub = db
    .select({
      eventId: sql<string>`${event.id}`.as('event_id'),
      week: sql<number>`${weeks(sql`${bandApplication.createdAt}`)}`.as('week'),
      nowWeek: sql<
        number | null
      >`case when ${deadline} > now() then ${weeks(sql`now()`)} end`.as(
        'now_week',
      ),
    })
    .from(bandApplication)
    .innerJoin(event, eq(event.id, bandApplication.eventId))
    .where(picked(f))
    .as('w');
  return db
    .select({
      eventId: sub.eventId,
      week: sql<number>`${sub.week}`.mapWith(Number),
      nowWeek: sql<number | null>`${sub.nowWeek}`.mapWith((v) =>
        v == null ? null : Number(v),
      ),
      applications: sql<number>`count(*)`.mapWith(Number),
    })
    .from(sub)
    .groupBy(sub.eventId, sub.week, sub.nowWeek);
}

/** Per festival and member of the booking team: how many they rated. */
export function raters(f: ApplicationFilter) {
  return db
    .select({
      eventId: bandApplication.eventId,
      viewerId: viewer.id,
      name: viewer.displayName,
      profilePicture: viewer.profilePicture,
      ratings: sql<number>`count(*)`.mapWith(Number),
    })
    .from(bandApplicationRating)
    .innerJoin(
      bandApplication,
      eq(bandApplication.id, bandApplicationRating.bandApplicationId),
    )
    .innerJoin(viewer, eq(viewer.id, bandApplicationRating.viewerId))
    .where(picked(f))
    .groupBy(bandApplication.eventId, viewer.id);
}
