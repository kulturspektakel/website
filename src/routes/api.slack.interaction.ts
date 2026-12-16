import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleSlackInteraction = lazyFn(
  () => import('../server/slack/interaction'),
  'handleSlackInteraction',
);

export const Route = createFileRoute('/api/slack/interaction')({
  server: {
    handlers: {
      POST: ({request}) => handleSlackInteraction(request),
    },
  },
});
