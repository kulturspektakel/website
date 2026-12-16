import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleSlackEvents = lazyFn(
  () => import('../server/slack/events'),
  'handleSlackEvents',
);

export const Route = createFileRoute('/api/slack/events')({
  server: {
    handlers: {
      POST: ({request}) => handleSlackEvents(request),
    },
  },
});
