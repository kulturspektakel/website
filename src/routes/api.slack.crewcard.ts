import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleCrewCardCommand = lazyFn(
  () => import('../server/slack/crewCard'),
  'handleCrewCardCommand',
);

export const Route = createFileRoute('/api/slack/crewcard')({
  server: {
    handlers: {
      POST: ({request}) => handleCrewCardCommand(request),
    },
  },
});
