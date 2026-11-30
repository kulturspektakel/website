import {createFileRoute, lazyFn} from '@tanstack/react-router';

const handleCreateMembershipApplication = lazyFn(
  () => import('../server/tasks/create-membership-application'),
  'handleCreateMembershipApplication',
);

export const Route = createFileRoute(
  '/api/tasks/create-membership-application',
)({
  server: {
    handlers: {
      POST: ({request}) => handleCreateMembershipApplication(request),
    },
  },
});
