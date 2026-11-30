import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleLists = lazyFn(() => import('../server/kultcash'), 'handleLists');

export const Route = createFileRoute('/api/kultcash/lists')({
  server: {
    handlers: {
      GET: ({request}) => handleLists(request),
    },
  },
});
