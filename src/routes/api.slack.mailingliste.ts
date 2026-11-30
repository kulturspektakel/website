import {createFileRoute, lazyFn} from '@tanstack/react-router';
import {apiErrorBoundary} from '../server/apiError.server';
import {verifySlackSignature} from '../server/slackAuth.server';

const handleMailingListCommand = lazyFn(
  () => import('../server/slack/mailingList'),
  'handleMailingListCommand',
);

export const Route = createFileRoute('/api/slack/mailingliste')({
  server: {
    middleware: [apiErrorBoundary, verifySlackSignature],
    handlers: {
      POST: ({request}) => handleMailingListCommand(request),
    },
  },
});
