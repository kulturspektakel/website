import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleSpotifyListeners = lazyFn(
  () => import('../server/tasks/spotify-listeners'),
  'handleSpotifyListeners',
);

export const Route = createFileRoute('/api/tasks/spotify-listeners')({
  server: {
    handlers: {
      POST: ({request}) => handleSpotifyListeners(request),
    },
  },
});
