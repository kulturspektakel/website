import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleSpotifyImage = lazyFn(
  () => import('../server/tasks/spotify-image'),
  'handleSpotifyImage',
);

export const Route = createFileRoute('/api/tasks/spotify-image')({
  server: {
    handlers: {
      POST: ({request}) => handleSpotifyImage(request),
    },
  },
});
