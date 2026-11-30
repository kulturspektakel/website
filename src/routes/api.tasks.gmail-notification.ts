import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleGmailNotification = lazyFn(
  () => import('../server/tasks/gmail-notification'),
  'handleGmailNotification',
);

export const Route = createFileRoute('/api/tasks/gmail-notification')({
  server: {
    handlers: {
      POST: ({request}) => handleGmailNotification(request),
    },
  },
});
