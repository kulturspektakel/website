import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleNuclinoTokenCommand = lazyFn(
  () => import('../server/slack/token'),
  'handleNuclinoTokenCommand',
);
const handleNuclinoTokenRedirect = lazyFn(
  () => import('../server/slack/token'),
  'handleNuclinoTokenRedirect',
);

export const Route = createFileRoute('/api/slack/token')({
  server: {
    // POST = Slack slash command (signature-verified by the /api/slack layout
    // route), GET = the modal button's redirect link (browser request, no Slack
    // signature — passed through by verifySlackSignature and gated by its own
    // one-time nonce).
    handlers: {
      POST: ({request}) => handleNuclinoTokenCommand(request),
      GET: ({request}) => handleNuclinoTokenRedirect(request),
    },
  },
});
