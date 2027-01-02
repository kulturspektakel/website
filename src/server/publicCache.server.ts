import {setResponseHeader} from '@tanstack/react-start/server';

// `stale-while-revalidate` so expiry never makes a visitor wait on a cold
// render: past the hour the edge serves the stale response immediately and
// refreshes behind it.
export const PUBLIC_CACHE_CONTROL =
  'public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400';

/**
 * Marks the current response as publicly cacheable, for the loader server fns
 * of the public pages.
 *
 * The SSR document is already cached through `loadEvent`, but on client-side
 * navigation and hover preloads each loader is its own `/_serverFn` GET, which
 * without this header invoked the function and hit the database every time.
 * The value is the one `loadEvent` sets, so during SSR, where these calls set
 * the document's header too, the page's caching is unchanged.
 *
 * Only for responses that are the same for every visitor.
 */
export function cachePublicly() {
  setResponseHeader('Cache-Control', PUBLIC_CACHE_CONTROL);
}
