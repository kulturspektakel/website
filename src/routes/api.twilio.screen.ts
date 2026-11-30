import {createFileRoute, lazyFn} from '@tanstack/react-router';
import {apiErrorBoundary} from '../server/apiError.server';
import {verifyTwilioSignature} from '../server/twilioAuth.server';

const handleTwilioScreen = lazyFn(
  () => import('../server/twilioRouting'),
  'handleTwilioScreen',
);

export const Route = createFileRoute('/api/twilio/screen')({
  server: {
    middleware: [apiErrorBoundary, verifyTwilioSignature],
    handlers: {
      POST: ({request}) => handleTwilioScreen(request),
    },
  },
});
