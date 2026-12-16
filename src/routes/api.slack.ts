import {createFileRoute} from '@tanstack/react-router';
import {apiErrorBoundary} from '../server/apiError.server';
import {verifySlackSignature} from '../server/slackAuth.server';

/**
 * Layout route for `/api/slack/*`. Its server middleware runs for every Slack
 * subroute, so each handler is wrapped in the API error boundary and every POST
 * is Slack-signature verified without per-route boilerplate — a new Slack route
 * can't forget to opt in. Non-POST requests pass through `verifySlackSignature`
 * untouched (the `/api/slack/token` GET redirect, gated by its own nonce).
 */
export const Route = createFileRoute('/api/slack')({
  server: {
    middleware: [apiErrorBoundary, verifySlackSignature],
  },
});
