import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleSendEmail = lazyFn(
  () => import('../server/tasks/send-email'),
  'handleSendEmail',
);

export const Route = createFileRoute('/api/tasks/send-email')({
  server: {
    handlers: {
      POST: ({request}) => handleSendEmail(request),
    },
  },
});
