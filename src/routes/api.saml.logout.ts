import {createFileRoute, lazyFn} from '@tanstack/react-router';
import {apiErrorBoundary} from '../server/apiError.server';

const handleSamlLogout = lazyFn(
  () => import('../server/saml'),
  'handleSamlLogout',
);

export const Route = createFileRoute('/api/saml/logout')({
  server: {
    middleware: [apiErrorBoundary],
    handlers: {
      GET: ({request}) => handleSamlLogout(request),
    },
  },
});
