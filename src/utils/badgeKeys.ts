// The badge keys on their own, apart from `badgeConfig`. The card routes
// validate `?badge=` in `validateSearch`, which isn't code-split, so importing
// `badgeConfig` there put all of it (inlined twemoji SVGs, date logic, the
// activity components) in the entry chunk every page loads. `badgeConfig` is
// typed against this list, so the two can't drift.
export const BADGE_KEYS = [
  'earlyBird',
  'lokalPatriot',
  'dauercamper',
  'investor',
  'globetrotter',
  'bucketlist',
  'tierfreundin',
  'flash',
  'spendierhosen',
  'hydrationHomie',
  'pfandsammlerin',
  'keineTermine',
  'weinAufBier',
  'wieImmer',
  'bleifrei',
  'nachteule',
  'uebermuedet',
  'feierabendbier',
  'konterhalbe',
  'zuckerrausch',
  'erreichbarBleiben',
] as const;

export type BadgeKey = (typeof BADGE_KEYS)[number];

const badgeKeySet = new Set<string>(BADGE_KEYS);

/**
 * The `?badge=` search param of the card and holder pages (a link from the
 * badge DM): a known badge key, or nothing.
 */
export function validateBadgeSearch(search: {badge?: unknown}): {
  badge?: BadgeKey;
} {
  return typeof search.badge === 'string' && badgeKeySet.has(search.badge)
    ? {badge: search.badge as BadgeKey}
    : {};
}
