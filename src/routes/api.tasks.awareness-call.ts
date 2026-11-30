import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleAwarenessCall = lazyFn(
  () => import('../server/tasks/awareness-call'),
  'handleAwarenessCall',
);

export const Route = createFileRoute('/api/tasks/awareness-call')({
  server: {
    handlers: {
      POST: ({request}) => handleAwarenessCall(request),
    },
  },
});
