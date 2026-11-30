import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleLog = lazyFn(() => import('../server/kultcash'), 'handleLog');

export const Route = createFileRoute('/api/kultcash/log')({
  server: {
    handlers: {
      POST: ({request}) => handleLog(request),
    },
  },
});
