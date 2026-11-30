import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleGmailReminder = lazyFn(
  () => import('../server/tasks/gmail-reminder'),
  'handleGmailReminder',
);

export const Route = createFileRoute('/api/tasks/gmail-reminder')({
  server: {
    handlers: {
      POST: ({request}) => handleGmailReminder(request),
    },
  },
});
