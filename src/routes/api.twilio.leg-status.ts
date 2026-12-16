import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleTwilioLegStatus = lazyFn(
  () => import('../server/twilioRouting'),
  'handleTwilioLegStatus',
);

export const Route = createFileRoute('/api/twilio/leg-status')({
  server: {
    handlers: {
      POST: ({request, context}) =>
        handleTwilioLegStatus(context.twilioParams, request),
    },
  },
});
