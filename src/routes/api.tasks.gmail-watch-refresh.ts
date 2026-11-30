import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleGmailWatchRefresh = lazyFn(
  () => import('../server/tasks/gmail-watch-refresh'),
  'handleGmailWatchRefresh',
);

export const Route = createFileRoute('/api/tasks/gmail-watch-refresh')({
  server: {
    handlers: {
      POST: () => handleGmailWatchRefresh(),
    },
  },
});
