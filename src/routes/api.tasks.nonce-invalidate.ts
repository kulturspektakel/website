import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleNonceInvalidate = lazyFn(
  () => import('../server/tasks/nonce-invalidate'),
  'handleNonceInvalidate',
);

export const Route = createFileRoute('/api/tasks/nonce-invalidate')({
  server: {
    handlers: {
      POST: ({request}) => handleNonceInvalidate(request),
    },
  },
});
