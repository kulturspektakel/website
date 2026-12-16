import {createFileRoute} from '@tanstack/react-router';
import {dispatchTask} from '../server/tasks';

/**
 * `POST /api/tasks/<task>` for every Cloud Tasks / Scheduler / Pub/Sub task.
 * Auth (OIDC `aud` = `<task>`) and error mapping come from the `api.tasks`
 * layout's middleware; the handler map lives in `src/server/tasks/index.ts`.
 */
export const Route = createFileRoute('/api/tasks/$task')({
  server: {
    handlers: {
      POST: ({request, params}) => dispatchTask(params.task, request),
    },
  },
});
