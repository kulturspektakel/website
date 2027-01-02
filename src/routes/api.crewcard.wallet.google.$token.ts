import {createFileRoute, lazyFn} from '@tanstack/react-router';
import {apiErrorBoundary} from '../server/apiError.server';

const handleGoogleWalletPass = lazyFn(
  () => import('../server/googleWalletPass'),
  'handleGoogleWalletPass',
);

export const Route = createFileRoute('/api/crewcard/wallet/google/$token')({
  server: {
    middleware: [apiErrorBoundary],
    handlers: {
      GET: ({params}) => handleGoogleWalletPass(params.token),
    },
  },
});
