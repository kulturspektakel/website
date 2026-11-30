import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleFacebookLikes = lazyFn(
  () => import('../server/tasks/facebook-likes'),
  'handleFacebookLikes',
);

export const Route = createFileRoute('/api/tasks/facebook-likes')({
  server: {
    handlers: {
      POST: ({request}) => handleFacebookLikes(request),
    },
  },
});
