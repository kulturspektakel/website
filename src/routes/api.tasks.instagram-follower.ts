import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleInstagramFollower = lazyFn(
  () => import('../server/tasks/instagram-follower'),
  'handleInstagramFollower',
);

export const Route = createFileRoute('/api/tasks/instagram-follower')({
  server: {
    handlers: {
      POST: ({request}) => handleInstagramFollower(request),
    },
  },
});
