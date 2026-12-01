import {createServerFn} from '@tanstack/react-start';
import {enqueueGcpTask} from './enqueueGcpTask.server';
import {spuelmobilRequestSchema} from '../utils/spuelmobil';

/**
 * Rental request from the form on the public `/spülmobil` page. Only
 * validates and hands off to the `create-spuelmobil-request` task, which does
 * the notifying (Slack, lager@, confirmation to the requester) with retries.
 */
export const requestSpuelmobil = createServerFn()
  .validator(spuelmobilRequestSchema)
  .handler(async ({data}) => {
    await enqueueGcpTask('create-spuelmobil-request', data);
  });
