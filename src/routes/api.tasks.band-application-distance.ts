import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleBandApplicationDistance = lazyFn(
  () => import('../server/tasks/band-application-distance'),
  'handleBandApplicationDistance',
);

export const Route = createFileRoute('/api/tasks/band-application-distance')({
  server: {
    handlers: {
      POST: ({request}) => handleBandApplicationDistance(request),
    },
  },
});
