import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleOwnTracksCommand = lazyFn(
  () => import('../server/slack/owntracks'),
  'handleOwnTracksCommand',
);

export const Route = createFileRoute('/api/slack/owntracks')({
  server: {
    handlers: {
      POST: ({request}) => handleOwnTracksCommand(request),
    },
  },
});
