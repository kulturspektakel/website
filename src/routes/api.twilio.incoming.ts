import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleTwilioIncoming = lazyFn(
  () => import('../server/twilioRouting'),
  'handleTwilioIncoming',
);

export const Route = createFileRoute('/api/twilio/incoming')({
  server: {
    handlers: {
      POST: ({context}) => handleTwilioIncoming(context.twilioParams),
    },
  },
});
