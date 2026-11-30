import {createFileRoute, lazyFn} from '@tanstack/react-router';
import {apiErrorBoundary} from '../server/apiError.server';

const handleAppleWalletPass = lazyFn(
  () => import('../server/appleWalletPass'),
  'handleAppleWalletPass',
);

export const Route = createFileRoute('/api/crewcard/wallet/apple/$token')({
  server: {
    middleware: [apiErrorBoundary],
    handlers: {
      GET: ({params}) => handleAppleWalletPass(params.token),
    },
  },
});
