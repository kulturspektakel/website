import {createFileRoute, lazyFn} from '@tanstack/react-router';
import {apiErrorBoundary} from '../server/apiError.server';
import {verifySlackSignature} from '../server/slackAuth.server';

const handleTwoFactorCommand = lazyFn(
  () => import('../server/slack/twofactor'),
  'handleTwoFactorCommand',
);

export const Route = createFileRoute('/api/slack/twofactor')({
  server: {
    middleware: [apiErrorBoundary, verifySlackSignature],
    handlers: {
      POST: ({request}) => handleTwoFactorCommand(request),
    },
  },
});
