import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleSendGmail = lazyFn(
  () => import('../server/tasks/send-gmail'),
  'handleSendGmail',
);

export const Route = createFileRoute('/api/tasks/send-gmail')({
  server: {
    handlers: {
      POST: ({request}) => handleSendGmail(request),
    },
  },
});
