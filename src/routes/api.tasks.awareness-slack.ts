import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleAwarenessSlack = lazyFn(
  () => import('../server/tasks/awareness-slack'),
  'handleAwarenessSlack',
);

export const Route = createFileRoute('/api/tasks/awareness-slack')({
  server: {
    handlers: {
      POST: ({request}) => handleAwarenessSlack(request),
    },
  },
});
