import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleTwilioScreen = lazyFn(
  () => import('../server/twilioRouting'),
  'handleTwilioScreen',
);

export const Route = createFileRoute('/api/twilio/screen')({
  server: {
    handlers: {
      POST: ({request}) => handleTwilioScreen(request),
    },
  },
});
