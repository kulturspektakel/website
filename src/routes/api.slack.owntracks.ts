import {createFileRoute, lazyFn} from '@tanstack/react-router';
import {apiErrorBoundary} from '../server/apiError.server';
import {verifySlackSignature} from '../server/slackAuth.server';

const handleOwnTracksCommand = lazyFn(
  () => import('../server/slack/owntracks'),
  'handleOwnTracksCommand',
);

export const Route = createFileRoute('/api/slack/owntracks')({
  server: {
    middleware: [apiErrorBoundary, verifySlackSignature],
    handlers: {
      POST: ({request}) => handleOwnTracksCommand(request),
    },
  },
});
