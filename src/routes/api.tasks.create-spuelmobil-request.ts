import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleCreateSpuelmobilRequest = lazyFn(
  () => import('../server/tasks/create-spuelmobil-request'),
  'handleCreateSpuelmobilRequest',
);

export const Route = createFileRoute('/api/tasks/create-spuelmobil-request')({
  server: {
    handlers: {
      POST: ({request}) => handleCreateSpuelmobilRequest(request),
    },
  },
});
