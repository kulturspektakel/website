import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleBandApplicationDemo = lazyFn(
  () => import('../server/tasks/band-application-demo'),
  'handleBandApplicationDemo',
);

export const Route = createFileRoute('/api/tasks/band-application-demo')({
  server: {
    handlers: {
      POST: ({request}) => handleBandApplicationDemo(request),
    },
  },
});
