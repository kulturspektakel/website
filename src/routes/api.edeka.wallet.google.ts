import {createFileRoute, lazyFn} from '@tanstack/react-router';
import {apiErrorBoundary} from '../server/apiError.server';

const handleEdekaGoogleWallet = lazyFn(
  () => import('../server/edekaWalletPass'),
  'handleEdekaGoogleWallet',
);

export const Route = createFileRoute('/api/edeka/wallet/google')({
  server: {
    middleware: [apiErrorBoundary],
    handlers: {
      GET: () => handleEdekaGoogleWallet(),
    },
  },
});
