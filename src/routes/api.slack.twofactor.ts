import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleTwoFactorCommand = lazyFn(
  () => import('../server/slack/twofactor'),
  'handleTwoFactorCommand',
);

export const Route = createFileRoute('/api/slack/twofactor')({
  server: {
    handlers: {
      POST: ({request}) => handleTwoFactorCommand(request),
    },
  },
});
