import {createFileRoute, lazyFn} from '@tanstack/react-router';
import {apiErrorBoundary} from '../server/apiError.server';
import {verifyTwilioSignature} from '../server/twilioAuth.server';

const handleTwilioAccept = lazyFn(
  () => import('../server/twilioRouting'),
  'handleTwilioAccept',
);

export const Route = createFileRoute('/api/twilio/accept')({
  server: {
    middleware: [apiErrorBoundary, verifyTwilioSignature],
    handlers: {
      POST: ({request, context}) =>
        handleTwilioAccept(context.twilioParams, request),
    },
  },
});
