// Sentry must initialize before the request handler is created.
import './instrument.server';
import {
  createStartHandler,
  defaultStreamHandler,
} from '@tanstack/react-start/server';
import {wrapFetchWithSentry} from '@sentry/tanstackstart-react';
import {shortUrlRedirect} from './server/shortUrlRedirect';
import {legacyNoiseRedirect} from './server/legacyNoiseRedirect';

const handler = createStartHandler(defaultStreamHandler);

export default wrapFetchWithSentry({
  fetch: async (request: Request) => {
    // kult.wiki short-URL redirects (no-op for every other host)
    const shortUrl = await shortUrlRedirect(request);
    if (shortUrl) {
      return shortUrl;
    }

    // /crew/lautstaerke/** → /crew/noise/** (no-op for every other path)
    const legacyNoise = legacyNoiseRedirect(request);
    if (legacyNoise) {
      return legacyNoise;
    }

    const url = new URL(request.url);
    // `/$/…` and `/$$/…` are KultCards, `/$c/…` is a CrewCard.
    const match = url.pathname.match(/^\/\$([\$c]?)\/([A-Za-z0-9\-_]+)\/?$/);

    if (match && match.length === 3) {
      const route = match[1] === 'c' ? 'crew' : 'kult';
      return new Response(null, {
        status: 302,
        headers: {
          // Keeps the query, e.g. `?badge=…`.
          Location: `/card/${match[2]}/${route}${url.search}`,
        },
      });
    }

    return handler(request);
  },
});
