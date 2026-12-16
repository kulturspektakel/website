import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleBonbudeCommand = lazyFn(
  () => import('../server/slack/bonbude'),
  'handleBonbudeCommand',
);

export const Route = createFileRoute('/api/slack/bonbude')({
  server: {
    handlers: {
      POST: ({request}) => handleBonbudeCommand(request),
    },
  },
});
