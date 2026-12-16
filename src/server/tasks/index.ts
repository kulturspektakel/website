import {ApiError} from '../apiError.server';
import {readJsonPayload} from '../readJsonPayload.server';

/**
 * Tasks enqueued by our own code via `enqueueGcpTask` (Cloud Tasks): task name
 * → JSON payload. The task name is both the URL (`/api/tasks/<name>`) and the
 * OIDC audience.
 */
export type QueuedTaskPayloads = {
  'awareness-call': import('./awareness-call').AwarenessCallPayload;
  'awareness-slack': import('./awareness-slack').AwarenessSlackPayload;
  'band-application-demo': import('./band-application-demo').BandApplicationDemoPayload;
  'band-application-distance': import('./band-application-distance').BandApplicationDistancePayload;
  'create-band-application': import('./create-band-application').CreateBandApplicationPayload;
  'create-membership-application': import('./create-membership-application').CreateMembershipApplicationPayload;
  'create-nonce-request': import('./create-nonce-request').CreateNonceRequestPayload;
  'create-rental-request': import('./create-rental-request').CreateRentalRequestPayload;
  'crew-card-enrolled': import('./crew-card-enrolled').CrewCardEnrolledPayload;
  'crew-card-order': import('./crew-card-order').CrewCardOrderPayload;
  'facebook-likes': import('./facebook-likes').FacebookLikesPayload;
  'gmail-classify': import('./gmail-classify').GmailClassifyPayload;
  'gmail-reminder': import('./gmail-reminder').GmailReminderPayload;
  'instagram-follower': import('./instagram-follower').InstagramFollowerPayload;
  'nonce-invalidate': import('./nonce-invalidate').NonceInvalidatePayload;
  'nonce-request-invalidate': import('./nonce-request-invalidate').NonceRequestInvalidatePayload;
  'send-email': import('./send-email').SendEmailPayload;
  'send-gmail': import('./send-gmail').SendGmailPayload;
  'spotify-image': import('./spotify-image').SpotifyImagePayload;
  'spotify-listeners': import('./spotify-listeners').SpotifyListenersPayload;
};

/**
 * Every task route under `/api/tasks/`: the queued tasks plus the ones GCP
 * triggers directly (see terraform/production.tf). `void` = no request body.
 */
export type TaskPayloads = QueuedTaskPayloads & {
  /** Pub/Sub push subscription. */
  'gmail-notification': import('./gmail-notification').GmailNotificationPayload;
  /** Cloud Scheduler cron. */
  'gmail-watch-refresh': void;
  /** Cloud Scheduler cron. */
  'nuclino-update-message': void;
};

export type TaskName = keyof TaskPayloads;

/** Return a `Response` only for a non-204 result; `void` means 204. */
type TaskHandler<K extends TaskName> = (
  payload: TaskPayloads[K],
) => Promise<Response | void>;

/**
 * Lazy so a cold start only loads the handler (and its dependencies) of the
 * task being run.
 */
const handlers: {[K in TaskName]: () => Promise<TaskHandler<K>>} = {
  'awareness-call': () =>
    import('./awareness-call').then((m) => m.handleAwarenessCall),
  'awareness-slack': () =>
    import('./awareness-slack').then((m) => m.handleAwarenessSlack),
  'band-application-demo': () =>
    import('./band-application-demo').then((m) => m.handleBandApplicationDemo),
  'band-application-distance': () =>
    import('./band-application-distance').then(
      (m) => m.handleBandApplicationDistance,
    ),
  'create-band-application': () =>
    import('./create-band-application').then(
      (m) => m.handleCreateBandApplication,
    ),
  'create-membership-application': () =>
    import('./create-membership-application').then(
      (m) => m.handleCreateMembershipApplication,
    ),
  'create-nonce-request': () =>
    import('./create-nonce-request').then((m) => m.handleCreateNonceRequest),
  'create-rental-request': () =>
    import('./create-rental-request').then((m) => m.handleCreateRentalRequest),
  'crew-card-enrolled': () =>
    import('./crew-card-enrolled').then((m) => m.handleCrewCardEnrolled),
  'crew-card-order': () =>
    import('./crew-card-order').then((m) => m.handleCrewCardOrder),
  'facebook-likes': () =>
    import('./facebook-likes').then((m) => m.handleFacebookLikes),
  'gmail-classify': () =>
    import('./gmail-classify').then((m) => m.handleGmailClassify),
  'gmail-notification': () =>
    import('./gmail-notification').then((m) => m.handleGmailNotification),
  'gmail-reminder': () =>
    import('./gmail-reminder').then((m) => m.handleGmailReminder),
  'gmail-watch-refresh': () =>
    import('./gmail-watch-refresh').then((m) => m.handleGmailWatchRefresh),
  'instagram-follower': () =>
    import('./instagram-follower').then((m) => m.handleInstagramFollower),
  'nonce-invalidate': () =>
    import('./nonce-invalidate').then((m) => m.handleNonceInvalidate),
  'nonce-request-invalidate': () =>
    import('./nonce-request-invalidate').then(
      (m) => m.handleNonceRequestInvalidate,
    ),
  'nuclino-update-message': () =>
    import('./nuclino-update-message').then(
      (m) => m.handleNuclinoUpdateMessage,
    ),
  'send-email': () => import('./send-email').then((m) => m.handleSendEmail),
  'send-gmail': () => import('./send-gmail').then((m) => m.handleSendGmail),
  'spotify-image': () =>
    import('./spotify-image').then((m) => m.handleSpotifyImage),
  'spotify-listeners': () =>
    import('./spotify-listeners').then((m) => m.handleSpotifyListeners),
};

type NoPayloadTask = {
  [K in TaskName]: TaskPayloads[K] extends void ? K : never;
}[TaskName];

/** Tasks whose body is never read (the scheduler sends none). */
const NO_PAYLOAD: Record<NoPayloadTask, true> = {
  'gmail-watch-refresh': true,
  'nuclino-update-message': true,
};

function isTaskName(task: string): task is TaskName {
  return Object.hasOwn(handlers, task);
}

/**
 * Run the handler for `/api/tasks/<task>`. Throws `ApiError(404)` for an
 * unknown task and `ApiError(400)` for a malformed JSON body; both are mapped
 * to responses by the layout's `apiErrorBoundary`. Returns 204 unless the
 * handler returned its own `Response`.
 */
export async function dispatchTask(
  task: string,
  request: Request,
): Promise<Response> {
  if (!isTaskName(task)) {
    throw new ApiError(404, 'Not Found');
  }
  const payload = Object.hasOwn(NO_PAYLOAD, task)
    ? undefined
    : await readJsonPayload<unknown>(request);
  const handler = (await handlers[task]()) as TaskHandler<typeof task>;
  const res = await handler(payload as TaskPayloads[typeof task]);
  return res ?? new Response(null, {status: 204});
}
