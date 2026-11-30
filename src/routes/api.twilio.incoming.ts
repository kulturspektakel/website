import {createFileRoute, lazyFn} from '@tanstack/react-router';
import {apiErrorBoundary} from '../server/apiError.server';
import {verifyTwilioSignature} from '../server/twilioAuth.server';

const handleTwilioIncoming = lazyFn(
  () => import('../server/twilioRouting'),
  'handleTwilioIncoming',
);

export const Route = createFileRoute('/api/twilio/incoming')({
  server: {
    middleware: [apiErrorBoundary, verifyTwilioSignature],
    handlers: {
      POST: ({context}) => handleTwilioIncoming(context.twilioParams),
    },
  },
});
