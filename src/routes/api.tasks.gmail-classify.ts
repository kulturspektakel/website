import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleGmailClassify = lazyFn(
  () => import('../server/tasks/gmail-classify'),
  'handleGmailClassify',
);

export const Route = createFileRoute('/api/tasks/gmail-classify')({
  server: {
    handlers: {
      POST: ({request}) => handleGmailClassify(request),
    },
  },
});
