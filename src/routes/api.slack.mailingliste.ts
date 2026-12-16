import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleMailingListCommand = lazyFn(
  () => import('../server/slack/mailingList'),
  'handleMailingListCommand',
);

export const Route = createFileRoute('/api/slack/mailingliste')({
  server: {
    handlers: {
      POST: ({request}) => handleMailingListCommand(request),
    },
  },
});
