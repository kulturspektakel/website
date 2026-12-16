import {createFileRoute} from '@tanstack/react-router';
import {apiErrorBoundary} from '../server/apiError.server';
import {verifyTwilioSignature} from '../server/twilioAuth.server';

/**
 * Layout route for `/api/twilio/*`. Its server middleware runs for every Twilio
 * webhook subroute, so each handler is wrapped in the API error boundary and
 * Twilio-signature verified, and receives the parsed form as
 * `context.twilioParams`, without per-route boilerplate.
 */
export const Route = createFileRoute('/api/twilio')({
  server: {
    middleware: [apiErrorBoundary, verifyTwilioSignature],
  },
});
