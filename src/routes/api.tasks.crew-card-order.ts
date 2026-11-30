import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleCrewCardOrder = lazyFn(
  () => import('../server/tasks/crew-card-order'),
  'handleCrewCardOrder',
);

export const Route = createFileRoute('/api/tasks/crew-card-order')({
  server: {
    handlers: {
      POST: ({request}) => handleCrewCardOrder(request),
    },
  },
});
