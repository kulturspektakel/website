import {eq} from 'drizzle-orm';
import {db} from '../../server/db.server';
import {bandApplication} from '../../server/db/schema';
import {enqueueGcpTask} from '../../server/enqueueGcpTask.server';
import {slackApiRequest} from '../../server/slack.server';
import {SlackChannel} from '../../utils/slackChannels';
import {contactRoleLabel} from '../../utils/bookingLabels';
import type {BookingContactRole} from '../../utils/enums';

export type CreateBandApplicationPayload = {id: string};

/**
 * Migrated from `~/api.kulturspektakel.de/src/tasks/createBandApplication.ts`.
 * Triggered after a band application is created: sends the confirmation email,
 * announces it on Slack, and fans out the enrichment tasks (distance, demo,
 * and — where the applicant provided links — facebook/instagram/spotify).
 */
export async function handleCreateBandApplication({
  id,
}: CreateBandApplicationPayload): Promise<void> {
  const application = await db.query.bandApplication.findFirst({
    where: eq(bandApplication.id, id),
    with: {event: true},
  });
  if (!application) {
    throw new Error(`BandApplication ${id} not found`);
  }

  const eventYear = application.event.start.getFullYear();
  const isDJ = application.genreCategory === 'DJ';

  // Keyed by application so a retry (e.g. after Slack failed) doesn't send the
  // confirmation mail or fan out the enrichment tasks a second time.
  const key = (task: string) => `${application.id}-${task}`;
  const work: Array<Promise<unknown>> = [
    enqueueGcpTask(
      'send-email',
      {
        template: 'confirmBandApplication',
        variables: {
          bandname: application.bandname,
          eventYear: String(eventYear),
        },
        to: application.email,
        from: isDJ
          ? 'Kulturspektakel Gauting <info@kulturspektakel.de>'
          : 'Kulturspektakel Gauting Booking <booking@kulturspektakel.de>',
      },
      {key: key('confirmation')},
    ),
    enqueueGcpTask(
      'band-application-distance',
      {id: application.id},
      {key: key('distance')},
    ),
  ];

  if (application.demo) {
    work.push(
      enqueueGcpTask(
        'band-application-demo',
        {id: application.id},
        {key: key('demo')},
      ),
    );
  }
  if (application.facebook) {
    work.push(
      enqueueGcpTask(
        'facebook-likes',
        {id: application.id},
        {key: key('facebook')},
      ),
    );
  }
  if (application.instagram) {
    work.push(
      enqueueGcpTask(
        'instagram-follower',
        {id: application.id},
        {key: key('instagram')},
      ),
    );
  }
  if (application.spotifyArtist) {
    work.push(
      enqueueGcpTask(
        'spotify-listeners',
        {id: application.id},
        {key: key('spotify-listeners')},
      ),
      enqueueGcpTask(
        'spotify-image',
        {id: application.id},
        {key: key('spotify-image')},
      ),
    );
  }

  await Promise.all(work);
  // Last: the only step that isn't deduplicated, so it runs once the rest
  // has succeeded.
  await postSlackAnnouncement(application, isDJ);
}

async function postSlackAnnouncement(
  application: {
    bandname: string;
    demo: string | null;
    genre: string | null;
    genreCategory: string;
    city: string;
    contactName: string;
    contactPhone: string;
    contactRole: BookingContactRole | null;
    numberOfArtists: number | null;
    email: string;
  },
  isDJ: boolean,
) {
  await slackApiRequest('chat.postMessage', {
    channel: isDJ ? SlackChannel.dj : SlackChannel.bandbewerbungen,
    text: `Bewerbung von „${application.bandname}“`,
    blocks: [
      {
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: application.demo
            ? '*<' + application.demo + '|' + application.bandname + '>*'
            : `*${application.bandname}*`,
        },
      },
      {
        type: 'section',
        fields: [
          {
            type: 'mrkdwn',
            text: `*Genre:*\n${application.genre ?? application.genreCategory}`,
          },
          {type: 'mrkdwn', text: `*Ort:*\n${application.city}`},
        ],
      },
      {
        type: 'context',
        elements: [
          {
            type: 'mrkdwn',
            text: `*AnsprechpartnerIn:* ${application.contactName}${application.contactRole ? ` [${contactRoleLabel(application.contactRole, isDJ || application.numberOfArtists === 1)}]` : ''} (${application.contactPhone}) ${application.email}`,
          },
        ],
      },
      {type: 'divider'},
    ],
  });
}
