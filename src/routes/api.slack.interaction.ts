import {createFileRoute, lazyFn} from '@tanstack/react-router';
import {apiErrorBoundary} from '../server/apiError.server';
import {verifySlackSignature} from '../server/slackAuth.server';

const handleSlackInteraction = lazyFn(
  () => import('../server/slack/interaction'),
  'handleSlackInteraction',
);

export const Route = createFileRoute('/api/slack/interaction')({
  server: {
    middleware: [apiErrorBoundary, verifySlackSignature],
    handlers: {
      POST: ({request}) => handleSlackInteraction(request),
    },
  },
});
