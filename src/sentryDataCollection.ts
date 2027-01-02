import type {init} from '@sentry/tanstackstart-react';

// Shared by `instrument.client.ts` and `instrument.server.ts`. Sentry v11
// collects everything by default when `dataCollection` is unset (v10's unset
// `sendDefaultPii` was restrictive), so this keeps the old, privacy-leaning
// behaviour (GDPR): no user info, cookies, bodies or local variables. Headers
// are limited to `user-agent`: `referer` would leak card tokens from URLs
// like `/card/<token>/…`.
export const dataCollection = {
  userInfo: false,
  cookies: false,
  httpHeaders: {allow: ['user-agent']},
  httpBodies: [],
  stackFrameVariables: false,
  databaseQueryData: false,
  queues: false,
} satisfies NonNullable<Parameters<typeof init>[0]>['dataCollection'];
