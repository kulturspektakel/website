import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleCreateBandApplication = lazyFn(
  () => import('../server/tasks/create-band-application'),
  'handleCreateBandApplication',
);

export const Route = createFileRoute('/api/tasks/create-band-application')({
  server: {
    handlers: {
      POST: ({request}) => handleCreateBandApplication(request),
    },
  },
});
