import {createServerFn} from '@tanstack/react-start';
import {enqueueGcpTask} from './enqueueGcpTask.server';
import {rentalRequestSchema} from '../utils/verleih';

/**
 * Rental request from the form on the public `/verleih/anfrage` page. Only
 * validates and hands off to the `create-rental-request` task, which does
 * the notifying (Slack, lager@, confirmation to the requester) with retries.
 */
export const requestRental = createServerFn({method: 'POST'})
  .validator(rentalRequestSchema)
  .handler(async ({data}) => {
    await enqueueGcpTask('create-rental-request', data);
  });
