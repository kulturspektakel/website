import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleNonceRequestInvalidate = lazyFn(
  () => import('../server/tasks/nonce-request-invalidate'),
  'handleNonceRequestInvalidate',
);

export const Route = createFileRoute('/api/tasks/nonce-request-invalidate')({
  server: {
    handlers: {
      POST: ({request}) => handleNonceRequestInvalidate(request),
    },
  },
});
