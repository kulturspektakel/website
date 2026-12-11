import {simpleParser} from 'mailparser';
import EmailReplyParser from 'email-reply-parser';
import {convert, type HtmlToTextOptions} from 'html-to-text';
import truncate from '../utils/truncate';

/**
 * Labels the Kultbot mail classifier can decide. Which of them an inbox gets,
 * and under which Gmail label name, is configured in `GMAIL_LABELS`
 * (`gmail.server.ts`).
 *
 * - `booking`: anything related to musical artists
 * - `bewerbung`: a band/artist (or its own management) applies directly, so
 *   the right reply is the online application form
 * - `verleih`: anything about someone renting/borrowing our equipment,
 *   including follow-ups
 * - `newsletter`: newsletters, mass mailings, marketing, cold sales pitches
 * - `actionRequired`: a person wrote to us and needs a reply
 */
export type KultbotLabel =
  'booking' | 'bewerbung' | 'verleih' | 'newsletter' | 'actionRequired';

/**
 * Decision model: TypeSafe Jev (https://docs.typesafe.ai). Pinned, because the
 * threshold below was evaluated against this version.
 */
const JEV_MODEL = 'jev-1.14.0';
const JEV_URL = 'https://api.typesafe.ai/v1/systemone';
/** Apply a label at p ≥ 0.7; below that it's left off (no "maybe" labels). */
const THRESHOLD = 0.7;
/** The ask is usually in the first lines; more body didn't improve results. */
const BODY_CHARS = 400;

const ARTIST = 'a musical artist, band, DJ or performer';

/**
 * Three independent questions, answered in one request. `topic` is exclusive
 * (one category per mail): `booking`, `bewerbung` and `verleih` are read from
 * it, the other options exist so the model has something to pick instead.
 * `newsletter` and `actionRequired` cut across topics, so they're separate.
 */
const QUESTIONS = {
  topic: {
    type: 'choice',
    instructions:
      "What is this email to a music festival's general inbox about?",
    criteria: {
      artist_application: `${ARTIST} (or their own management) applies or offers directly to play at the festival, as a first contact, where the right reply is to point them to our online application form.`,
      artist_other: `Anything else related to ${ARTIST}: follow-ups or reminders on earlier offers, questions about application conditions, problems with the form after applying, booking agencies pitching acts from their roster, custom stage proposals, artist PR and newsletters. The sender is the artist or represents them.`,
      equipment_rental:
        'Anything about someone renting or borrowing our equipment (Spülmobil/dishwashing trailer, tableware, tent, crêpe plate, …): requests, reservations, follow-ups, pickup/return, contracts, deposits, rental invoices, our rental listings. Not companies offering their rental equipment to us, not maintenance of our equipment.',
      music_organisation:
        'Another cultural or music organisation (association, venue, festival, music office, network) about cooperation, their own program, recommendations, nominations or awards, even if it involves music or musicians in general. Not when they offer a specific act to play at our festival.',
      municipality:
        'The local municipality (Gemeinde) about permits, venues, coordination, or its events.',
      funding:
        'Grant/funding applications, approvals, reporting (Förderung, Verwendungsnachweis), prizes and award nominations for the festival.',
      invoices_admin:
        'Invoices, contracts, insurance, GEMA, hosting, account notifications, form confirmations.',
      invitations:
        'Invitations to meetings, events, networking, general assemblies.',
      vendor:
        'A company selling or promoting a product or service (not an artist).',
      design: 'Poster or design competition submissions.',
    },
  },
  newsletter: {
    type: 'noul',
    instructions: 'Is this email a newsletter or promotion?',
    criteria: {
      true: 'Marketing sent to a mailing list or as cold outreach: company/association newsletters, product offers and advertising, sales pitches for a product or service, PR blasts or agency roster news about artists in general.',
      false:
        'A message meant for us specifically, even if it is a templated pitch: an artist or agency offering a specific act to play at our festival, invitations to meetings or events, invoices, account or review notifications, requests from clubs, schools or the municipality.',
    },
  },
  actionRequired: {
    type: 'noul',
    instructions:
      'Did a person write this email to us and expect a direct reply from us?',
    criteria: {
      true: 'A real person wrote to us specifically and needs an answer, decision or something from us: questions (also from artists about the application), requests, reminders, asks for documents, signatures, a callback or an RSVP. A mere thank-you/acknowledgement only counts if the email explicitly asks for a reply or confirmation.',
      false:
        'No reply needed: newsletters, mass mailings, marketing, sales or product pitches from companies and booking agencies pitching acts from their roster, bands or artists just sending their application or pitch (even if phrased as a question), automated notifications, invoices and payment notices, confirmations, autoreplies, FYI messages, submissions or arrangements that would only get a thank-you, invitations that ask for no answer.',
    },
  },
} as const;

type JevResponse = {
  answers: {
    topic: {
      probabilities: Record<keyof typeof QUESTIONS.topic.criteria, number>;
    };
    newsletter: {noul: number};
    actionRequired: {noul: number};
  };
};

/**
 * Classify a mail, given as the raw RFC 822 message (Gmail `format: 'raw'`,
 * base64url). Returns the probability per label; callers apply a label when
 * `p ≥ THRESHOLD` via `decidedLabels`. Throws if Jev is unreachable — callers
 * decide whether to fail open.
 */
export async function classifyMessage(
  raw: string,
): Promise<Record<KultbotLabel, number>> {
  const res = await jevRequest({
    model: JEV_MODEL,
    state: await messageState(raw),
    questions: QUESTIONS,
  });
  const p = res.answers.topic.probabilities;
  return {
    booking: p.artist_application + p.artist_other,
    bewerbung: p.artist_application,
    verleih: p.equipment_rental,
    newsletter: res.answers.newsletter.noul,
    actionRequired: res.answers.actionRequired.noul,
  };
}

export function decidedLabels(
  probabilities: Record<KultbotLabel, number>,
): KultbotLabel[] {
  return (Object.keys(probabilities) as KultbotLabel[]).filter(
    (label) => probabilities[label] >= THRESHOLD,
  );
}

async function jevRequest(body: object): Promise<JevResponse> {
  const apiKey = process.env.TYPESAFE_API_KEY;
  if (!apiKey) {
    throw new Error('TYPESAFE_API_KEY not set');
  }
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(JEV_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    // 429 rate limited / 529 overloaded: documented as retryable.
    if ((res.status === 429 || res.status === 529) && attempt < 2) {
      const retryAfter = Number(res.headers.get('retry-after')) * 1000;
      await new Promise((r) => setTimeout(r, retryAfter || 500 * 2 ** attempt));
      continue;
    }
    if (!res.ok) {
      throw new Error(`Jev ${res.status}: ${await res.text()}`);
    }
    return (await res.json()) as JevResponse;
  }
}

// ---------------------------------------------------------------------------
// State: what we send to Jev. Only sender (name + domain), subject, a bulk
// flag, attachment names and the start of the body. MIME, charsets and
// HTML → text are handled by mailparser (html-to-text as fallback), quoted replies and signatures are cut
// by email-reply-parser. Addresses and URLs become placeholders (privacy and
// fewer tokens).

async function messageState(raw: string) {
  const mail = await simpleParser(Buffer.from(raw, 'base64url'), {
    skipImageLinks: true,
  });
  const from = mail.from?.value.at(0);
  // Some HTML mails carry an empty text/plain part, so mailparser doesn't
  // derive `text` from the HTML itself.
  const text = mail.text?.trim()
    ? mail.text
    : mail.html
      ? convert(mail.html, HTML_TO_TEXT)
      : '';
  // Only the start is sent; don't run the parsers over huge newsletters.
  const body = new EmailReplyParser().parseReply(
    text.slice(0, 20 * BODY_CHARS),
  );
  return {
    from: from ? sender(from.name, from.address ?? '') : '',
    subject: clean(mail.subject ?? ''),
    bulk_mail: mail.headers.has('list-unsubscribe'),
    attachments: mail.attachments.flatMap((a) =>
      a.filename ? [clean(a.filename)] : [],
    ),
    body: truncate(clean(body), BODY_CHARS) ?? '',
  };
}

const HTML_TO_TEXT: HtmlToTextOptions = {
  wordwrap: false,
  selectors: [
    {selector: 'a', options: {ignoreHref: true}},
    {selector: 'img', format: 'skip'},
  ],
};

// Invisible characters newsletters pad their preheaders with.
const ZERO_WIDTH =
  /[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFEFF\uFFA0]/g;

function clean(text: string) {
  return text
    .replace(ZERO_WIDTH, '')
    .replace(/https?:\/\/\S+|www\.\S+/gi, '[link]')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
}

/** Display name + domain; the local part only for role addresses (booking@, info@ …), which is signal, not PII. */
function sender(name: string, address: string) {
  const [local, domain] = address.split('@');
  const role =
    /^(booking|management|mgmt|mngmt|info|music|band|artistbooking|kontakt|contact|hallo|hello|noreply|no-reply|newsletter|billing|service)$/i.test(
      local ?? '',
    );
  return [clean(name), domain && `<${role ? local : '…'}@${domain}>`]
    .filter(Boolean)
    .join(' ');
}
