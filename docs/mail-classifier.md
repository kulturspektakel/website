# Mail classifier (Kultbot labels)

Incoming mail is labelled by [TypeSafe Jev](https://docs.typesafe.ai), a
decision model. The labels can trigger moves to other inboxes and decide
whether reminders get sent. This doc records how it was designed and evaluated
(Dec 2026). The eval set itself was deleted because it consisted of real mail.

## Pipeline

1. A Pub/Sub Gmail watch calls `/api/tasks/gmail-notification`. It dedupes via
   `gmailReminders` and enqueues `gmail-classify`.
2. `src/server/tasks/gmail-classify.ts`:
   - **Label:** only inboxes listed in `GMAIL_LABELS` (`gmail.server.ts`) are
     classified. Each inbox maps classifier labels to its own Gmail label names.
     Label IDs differ per mailbox, so names are resolved at runtime. Labels an
     inbox doesn't map, or that don't exist in it, are skipped.
   - **Move:** only `GMAIL_MOVE_SOURCE` (info@) moves mail, as defined in
     `GMAIL_MOVES`, and only the first message of a thread, never a reply.
     The mail is inserted into the target inbox and trashed in the source.
     The target's own watch then handles notifications.
   - **Notify:** Slack, plus reminders. With `remindOnlyIfActionRequired`, a
     reminder is only sent when the mail got the ActionRequired label.
3. If Jev fails, the task fails open: no labels, and the usual Slack message
   and reminder.

## Labels

| Label | Meaning |
|---|---|
| `booking` | Anything related to musical artists |
| `bewerbung` | First-contact application by a band or its own management, where the right reply is the online form. Not follow-ups, not questions, not agency pitches |
| `verleih` | Anything about renting or borrowing our equipment, including follow-ups |
| `newsletter` | Newsletters, mass mailings, marketing, cold sales pitches |
| `actionRequired` | A person wrote to us and needs a reply. Not for a mere thank-you unless a reply is explicitly asked for. Not agency or sales pitches. Not bands just sending their application |

## Design decisions

- **One request, three independent questions** (`mailClassifier.server.ts`):
  - `topic` is a single-choice question. Booking, bewerbung and verleih are
    read from its probabilities:
    - booking = artist_application + artist_other
    - bewerbung = artist_application
    - verleih = equipment_rental
  - `newsletter` and `actionRequired` are yes/no questions.

  Jev evaluates each question in a request independently, and no code rule
  couples them. For example, "a newsletter never requires action" is
  deliberately *not* enforced.
- **A choice question beats one yes/no question per topic.** The other
  categories (music organisations, municipality, funding, invoices, invitations,
  vendor, design)
  give the model somewhere else to put a mail, which mostly fixed Bewerbung
  and Verleih recall. A separate yes/no question for Verleih did worse.
- **Explicit `true`/`false` criteria are needed for yes/no questions.** Without
  them, Newsletter flagged invitations and templated artist pitches.
- **What we send:**
  - display name plus domain of the sender (the local part only for role
    addresses such as booking@ or info@);
  - subject;
  - whether a `List-Unsubscribe` header exists;
  - attachment names;
  - the first **400 characters** of the body, after quotes and signatures
    are cut (`email-reply-parser`).

  URLs and addresses become placeholders. MIME and HTML decoding is done by
  `mailparser`. Some HTML mails carry an empty text/plain part, so
  `html-to-text` is the fallback.
- **Body length versus tokens.** The model needs only the start of the body.
  Averages from the first eval (one question per request):

  | State | Tokens/mail |
  |---|---|
  | Gmail snippet | 608 |
  | Body, first 400 characters | 693 |
  | Body, first 1200 characters | 843 |
  | Full body | 1010 |

  The snippet alone missed asks that come after the greeting. 1200 characters
  were marginally better for Booking but worse for Verleih. About 300 tokens
  of every request are fixed overhead. With the three production questions,
  a request is about **1,160 input tokens**, which at $0.042 per million
  tokens is roughly $0.05 per 1,000 mails.
- **Threshold:** a label is applied at p ≥ 0.7. During the eval, 0.3–0.7
  counted as "unsure". Confident mistakes (p ≥ 0.7 but wrong, or p ≤ 0.3 but
  right) were rare. The model is pinned (`jev-1.14.0`) because the threshold
  was tuned against it.

## Results

The eval set was 139 info@ threads (Aug–Dec 2026), one entry per thread
(first message), hand-labelled. Ground truth for Booking came from a manual
Gmail label. The other labels were drafted and then reviewed. Verleih was also
checked on 107 older Spülmobil/Lager threads.

Precision / recall at p ≥ 0.7, final production code:

| Label | Precision / recall | Positives in set |
|---|---|---|
| Booking | 96% / 100% | 43 |
| Bewerbung | 100% / 92% | 26 |
| Newsletter | 84% / 81% | 26 |
| Verleih | 100% / 67% | 6 |
| ActionRequired | 90% / 84% | 32 |
| Verleih, older equipment set | 100% / 89% | 95 |

The main set has only 6 Verleih positives, so one mail moves its recall by
17 points. The equipment set gives the more reliable number.

**Known weak spots:**
- Verleih misses are mostly mails without content, such as payment notices,
  autoreplies and "Rechnung Nr. …".
- Newsletter has false positives on personal invitations and association
  mailings that read like promotions.
- ActionRequired:
  - misses asks that are only implied, such as a poster submission ending
    with "über eine Rückmeldung freue ich mich", or "OK?";
  - over-flags follow-ups from bands.

**Follow-up (Dec 2026):** other music organisations (a cultural association
asking for young musicians, a music office nominating us for an award) scored
as Booking, because there was no topic option for them. Adding
`music_organisation` raised Booking precision from 84% to 89%, measured on the
182 info@ mails since August against the hand-made Gmail "Booking" label.
Recall went from 100% to 98%.

## Re-running an eval

Never commit eval data: it is real mail, including names, addresses and
phone numbers. Work in a scratch folder outside git, or gitignore its data.

1. **Ground truth:** label the first mail of each thread in Gmail (one Gmail
   label per classifier label), or keep a JSON list of
   `{id, <label>: boolean}`.
2. **Fetch:** use `gmailClient(account)` from `gmail.server.ts`.
   - `threads.list` (with `q: 'after:YYYY/MM/DD'`), then per thread the first
     message not sent by us, with `messages.get({format: 'raw'})`.
   - Take a thread's labels as the union of labels across its messages.
3. **Classify:** call `classifyMessage(raw)` directly. To see token usage, wrap
   `globalThis.fetch` and read `usage.input_tokens` from the Jev response.
   Cache responses by request hash so reruns are free.
4. **Score:** compute precision and recall at p ≥ 0.7, count 0.3–0.7 as
   unsure, and read every confident mistake. Most "model errors" in this round
   turned out to be labelling errors or unclear label definitions. Fix those
   in the criteria text, not in code.
