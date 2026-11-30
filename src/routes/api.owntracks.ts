import {createFileRoute, lazyFn} from '@tanstack/react-router';
import {apiErrorBoundary} from '../server/apiError.server';

const handleOwnTracks = lazyFn(
  () => import('../server/owntracks'),
  'handleOwnTracks',
);

export const Route = createFileRoute('/api/owntracks')({
  server: {
    // Auth is HTTP Basic (ownTracksPassword) checked inside the handler.
    middleware: [apiErrorBoundary],
    handlers: {
      POST: ({request}) => handleOwnTracks(request),
    },
  },
});
