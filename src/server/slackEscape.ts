/**
 * Escape a string for safe interpolation into a Slack `mrkdwn` field. Per
 * Slack's guidance, escaping `&`, `<` and `>` is sufficient — it also defuses
 * mention/link injection (`<!channel>`, `<@U…>`, `<url|text>`), since all of
 * those require a literal `<`.
 *
 * Its own module rather than part of `slack.server.ts`, which tests mock
 * wholesale: this has to keep working under those mocks.
 */
export function escapeSlack(value: string): string;
export function escapeSlack(value: string | null): string | null;
export function escapeSlack(value: string | null): string | null {
  return (
    value?.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') ??
    null
  );
}
