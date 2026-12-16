// Type-only: loaded in `gcpContext()` to keep google-gax off cold starts.
import type {CloudTasksClient} from '@google-cloud/tasks';
import type {QueuedTaskPayloads} from './tasks';

type EnqueueOptions = {
  scheduleAt?: Date;
  /**
   * User-controlled task name (alphanumerics, `_` or `-`, ≤ 500 chars). When
   * given, the task is created at a stable address. Omit to let Cloud Tasks
   * generate an id (faster, but no deduplication).
   *
   * Cloud Tasks deduplicates by name: after a task is deleted or completed,
   * the same key is rejected with `ALREADY_EXISTS` for up to ~1 hour
   * (deleted) / ~9 days (executed); `enqueueGcpTask` treats that as success,
   * so a retried task can safely re-enqueue its follow-ups with stable keys.
   */
  key?: string;
};

/**
 * Enqueue a task in our Cloud Tasks queue. The queue is configured (in
 * Terraform) to retry on non-2xx responses; this just adds the entry.
 *
 * Cloud Tasks will POST to `${SITE_URL}/api/tasks/${task}` with the payload as
 * a JSON body and an OIDC bearer token signed by
 * `GCP_TASKS_SERVICE_ACCOUNT_EMAIL` with `aud = task`. The matching
 * `gcpTasksAuth` middleware on the `/api/tasks` layout verifies that token, and
 * `dispatchTask` routes it to the handler.
 *
 * In dev (`NODE_ENV !== 'production'`) no real call is made — the helper logs
 * the payload and returns. This keeps the trigger route callable from a local
 * dev server without GCP credentials.
 *
 * Generic over `QueuedTaskPayloads` (see `./tasks`) so the payload type is
 * checked at every call site.
 */
export async function enqueueGcpTask<K extends keyof QueuedTaskPayloads>(
  task: K,
  payload: QueuedTaskPayloads[K],
  options?: EnqueueOptions,
): Promise<void> {
  if (process.env.NODE_ENV !== 'production') {
    const when = options?.scheduleAt
      ? ` at ${options.scheduleAt.toISOString()}`
      : '';
    const key = options?.key ? ` [key=${options.key}]` : '';
    console.log(`[enqueueGcpTask] dev no-op: ${task}${when}${key}`, payload);
    return;
  }

  const ctx = await gcpContext();
  const queuePath = queuePathForTask(ctx, task);
  try {
    await ctx.client.createTask({
      parent: queuePath,
      task: {
        name: options?.key ? `${queuePath}/tasks/${options.key}` : undefined,
        // Defer execution until `scheduleAt` if given (up to 30 days out, per
        // Cloud Tasks). Without it the task runs as soon as the queue can
        // dispatch it.
        scheduleTime: options?.scheduleAt
          ? {seconds: Math.floor(options.scheduleAt.getTime() / 1000)}
          : undefined,
        httpRequest: {
          url: `${ctx.siteUrl}/api/tasks/${task}`,
          httpMethod: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: Buffer.from(JSON.stringify(payload)).toString('base64'),
          oidcToken: {
            serviceAccountEmail: ctx.serviceAccountEmail,
            audience: task,
          },
        },
      },
    });
  } catch (e) {
    // gRPC ALREADY_EXISTS (code 6): a task with this key was already created,
    // e.g. by an earlier attempt of a retried task. That's what the key is for.
    if (options?.key && (e as {code?: number}).code === 6) {
      return;
    }
    throw e;
  }
}

/**
 * Tasks that scrape external, rate-limiting sites. They run on a separate
 * `scrapers` queue (see terraform) with a long backoff and low concurrency so
 * we back off rather than hammer a host that's already throttling us.
 * Everything else runs on the fail-fast `default` queue.
 */
const SCRAPER_TASKS = new Set<keyof QueuedTaskPayloads>([
  'band-application-demo',
  'instagram-follower',
  'spotify-listeners',
  'spotify-image',
]);

function queuePathForTask(
  ctx: GcpContext,
  task: keyof QueuedTaskPayloads,
): string {
  const queue = SCRAPER_TASKS.has(task) ? ctx.scraperQueue : ctx.defaultQueue;
  return ctx.client.queuePath(ctx.projectId, ctx.location, queue);
}

type GcpContext = {
  client: CloudTasksClient;
  projectId: string;
  location: string;
  defaultQueue: string;
  scraperQueue: string;
  serviceAccountEmail: string;
  siteUrl: string;
};

// Caches the promise, not the result, so concurrent first calls (e.g. the
// `Promise.all` in requestAwarenessHelp) share one client.
let cachedContext: Promise<GcpContext> | null = null;

function gcpContext(): Promise<GcpContext> {
  cachedContext ??= createGcpContext().catch((e) => {
    cachedContext = null;
    throw e;
  });
  return cachedContext;
}

async function createGcpContext(): Promise<GcpContext> {
  const {CloudTasksClient} = await import('@google-cloud/tasks');
  const projectId = process.env.GCP_PROJECT_ID;
  const credentials = JSON.parse(
    process.env.GCP_TASKS_SERVICE_ACCOUNT_KEY_JSON,
  );
  return {
    client: new CloudTasksClient({credentials, projectId}),
    projectId,
    location: process.env.GCP_LOCATION,
    defaultQueue: process.env.GCP_TASKS_QUEUE,
    scraperQueue: process.env.GCP_TASKS_SCRAPER_QUEUE,
    serviceAccountEmail: process.env.GCP_TASKS_SERVICE_ACCOUNT_EMAIL,
    siteUrl: process.env.SITE_URL,
  };
}
