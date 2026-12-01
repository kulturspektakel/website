import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleCreateRentalRequest = lazyFn(
  () => import('../server/tasks/create-rental-request'),
  'handleCreateRentalRequest',
);

export const Route = createFileRoute('/api/tasks/create-rental-request')({
  server: {
    handlers: {
      POST: ({request}) => handleCreateRentalRequest(request),
    },
  },
});
