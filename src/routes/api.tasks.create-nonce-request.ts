import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleCreateNonceRequest = lazyFn(
  () => import('../server/tasks/create-nonce-request'),
  'handleCreateNonceRequest',
);

export const Route = createFileRoute('/api/tasks/create-nonce-request')({
  server: {
    handlers: {
      POST: ({request}) => handleCreateNonceRequest(request),
    },
  },
});
