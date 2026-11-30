import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleNoiseLog = lazyFn(
  () => import('../server/noise'),
  'handleNoiseLog',
);

export const Route = createFileRoute('/api/noise/log')({
  server: {
    handlers: {
      POST: ({request, context}) => handleNoiseLog(request, context.device),
    },
  },
});
