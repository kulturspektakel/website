import * as Sentry from '@sentry/tanstackstart-react';
import {dataCollection} from './sentryDataCollection';

// Server-side Sentry init. Imported as the very first line of `server.ts` so it
// initializes before the request handler runs (serverless-friendly path — no
// `--import` flag, which doesn't apply to Vercel/Nitro functions).
// `import.meta.env.VITE_SENTRY_DSN` is inlined into the server bundle at build
// time by Vite, so it needs no runtime env lookup.
//
// Deliberately lean, because this runs on every cold start and cold starts
// dominate this function's billed Active CPU. The default integrations set up
// the auto-instrumentations (in v10 also an `import-in-the-middle` ESM loader
// hook, a large share of cold-start CPU; v11 dropped that). `captureException` needs
// none of it: `apiError.server.ts`, `shortUrlRedirect.ts` and the
// `sentryGlobal*` middlewares in `start.ts` all report explicitly rather than
// relying on auto-instrumentation, so error reporting is unaffected.
//
// The cost of this: no server-side performance tracing and less automatic
// context (no `linkedErrors`/`requestData` integrations). Errors still arrive.
//
// `tracesSampleRate` is deliberately absent rather than `0`: Sentry treats any
// non-nullish value as "spans enabled" and then samples none, so omitting it
// turns tracing off outright instead of keeping the machinery on for nothing.
Sentry.init({
  dsn: import.meta.env.VITE_SENTRY_DSN,
  // Only send to Sentry in production builds — no-op during `yarn dev`.
  enabled: import.meta.env.PROD,
  defaultIntegrations: false,
  dataCollection,
  beforeSend(event, hint) {
    // `notFound()` thrown from a server fn is control flow (it renders the 404
    // page), but `sentryGlobalFunctionMiddleware` captures it as
    // "Object captured as exception with keys: isNotFound".
    const e = hint.originalException;
    if (e != null && typeof e === 'object' && 'isNotFound' in e) {
      return null;
    }
    return event;
  },
});
