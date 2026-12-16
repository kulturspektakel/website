import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleTwilioAccept = lazyFn(
  () => import('../server/twilioRouting'),
  'handleTwilioAccept',
);

export const Route = createFileRoute('/api/twilio/accept')({
  server: {
    handlers: {
      POST: ({request, context}) =>
        handleTwilioAccept(context.twilioParams, request),
    },
  },
});
