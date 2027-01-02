import {createServerFn} from '@tanstack/react-start';
import {queryOptions} from '@tanstack/react-query';
import {getCurrentEvent} from './getCurrentEvent.server';
import {cachePublicly} from './publicCache.server';

export const loadEvent = createServerFn({method: 'GET'}).handler(async () => {
  // This header is what caches every public SSR document (see publicCache).
  cachePublicly();
  return {
    event: await getCurrentEvent(),
  };
});

// The current event is needed in three places the `/_main` layout's own loader data
// can't reach: `/_main/booking`'s `head`, and the two card routes' loaders. Route
// context used to carry it there, which is why this lived in `beforeLoad` — but
// `beforeLoad` has no staleness of any kind (`shouldSkipLoader` skips only on
// hydration and SSR-disabled matches), so it re-ran on every navigation.
//
// Going through the query cache instead means every one of those callers can ask for
// it independently and only the first ask costs anything: once per SSR request, once
// per client session.
// Matches the `max-age` the response above declares, so caching for this long adds no
// staleness beyond what the browser's own HTTP cache was already serving. Shared with
// the `/_main` route loader so the two can't drift.
export const CURRENT_EVENT_STALE_TIME = 3600 * 1000;

export const currentEventQuery = queryOptions({
  queryKey: ['currentEvent'],
  queryFn: () => loadEvent(),
  staleTime: CURRENT_EVENT_STALE_TIME,
  // Router loaders don't subscribe, so the default 5 minute `gcTime` would evict
  // this between navigations and quietly undo the caching above.
  gcTime: Infinity,
});
