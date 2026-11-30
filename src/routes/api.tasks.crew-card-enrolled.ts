import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleCrewCardEnrolled = lazyFn(
  () => import('../server/tasks/crew-card-enrolled'),
  'handleCrewCardEnrolled',
);

export const Route = createFileRoute('/api/tasks/crew-card-enrolled')({
  server: {
    handlers: {
      POST: ({request}) => handleCrewCardEnrolled(request),
    },
  },
});
