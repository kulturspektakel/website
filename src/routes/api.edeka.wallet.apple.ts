import {createFileRoute, lazyFn} from '@tanstack/react-router';
import {apiErrorBoundary} from '../server/apiError.server';

const handleEdekaWalletPass = lazyFn(
  () => import('../server/edekaWalletPass'),
  'handleEdekaWalletPass',
);

export const Route = createFileRoute('/api/edeka/wallet/apple')({
  server: {
    middleware: [apiErrorBoundary],
    handlers: {
      GET: () => handleEdekaWalletPass(),
    },
  },
});
