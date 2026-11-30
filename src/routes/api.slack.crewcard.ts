import {createFileRoute, lazyFn} from '@tanstack/react-router';
import {apiErrorBoundary} from '../server/apiError.server';
import {verifySlackSignature} from '../server/slackAuth.server';

const handleCrewCardCommand = lazyFn(
  () => import('../server/slack/crewCard'),
  'handleCrewCardCommand',
);

export const Route = createFileRoute('/api/slack/crewcard')({
  server: {
    middleware: [apiErrorBoundary, verifySlackSignature],
    handlers: {
      POST: ({request}) => handleCrewCardCommand(request),
    },
  },
});
