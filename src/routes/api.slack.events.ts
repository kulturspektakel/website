import {createFileRoute, lazyFn} from '@tanstack/react-router';
import {apiErrorBoundary} from '../server/apiError.server';
import {verifySlackSignature} from '../server/slackAuth.server';

const handleSlackEvents = lazyFn(
  () => import('../server/slack/events'),
  'handleSlackEvents',
);

export const Route = createFileRoute('/api/slack/events')({
  server: {
    middleware: [apiErrorBoundary, verifySlackSignature],
    handlers: {
      POST: ({request}) => handleSlackEvents(request),
    },
  },
});
