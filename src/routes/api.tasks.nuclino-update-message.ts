import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleNuclinoUpdateMessage = lazyFn(
  () => import('../server/tasks/nuclino-update-message'),
  'handleNuclinoUpdateMessage',
);

export const Route = createFileRoute('/api/tasks/nuclino-update-message')({
  server: {
    handlers: {
      POST: () => handleNuclinoUpdateMessage(),
    },
  },
});
