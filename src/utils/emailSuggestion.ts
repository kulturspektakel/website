import {z} from 'zod';

/**
 * Email field for form schemas: trims surrounding whitespace before checking
 * the format, so the parsed value is what gets stored and mailed.
 */
export const emailSchema = z
  .string('Bitte gültige E-Mail-Adresse eingeben')
  .trim()
  .pipe(z.email('Bitte gültige E-Mail-Adresse eingeben'));

/**
 * Domains most band and membership applicants use, taken from the existing
 * BandApplication rows. A domain close to one of these is probably a typo.
 */
const PROVIDERS = [
  'gmail.com',
  'googlemail.com',
  'gmx.de',
  'gmx.net',
  'gmx.at',
  'gmx.ch',
  'gmx.com',
  'web.de',
  't-online.de',
  'hotmail.com',
  'hotmail.de',
  'icloud.com',
  'me.com',
  'yahoo.de',
  'yahoo.com',
  'outlook.de',
  'outlook.com',
  'aol.com',
  'posteo.de',
  'arcor.de',
  'online.de',
  'mail.de',
  'proton.me',
  'protonmail.com',
  'freenet.de',
  'email.de',
  'mailbox.org',
  'ymail.com',
  'live.de',
  'live.com',
];

/**
 * Real domains that sit close to a provider above and must not be "corrected".
 */
const LOOKALIKES = new Set([
  'o2online.de',
  'hotmail.it',
  'hotmail.fr',
  'hotmail.at',
  'hotmail.ch',
  'posteo.net',
]);

/** Domains that look valid but almost always mean a specific other one. */
const KNOWN_TYPOS: Record<string, string> = {
  'gmail.de': 'gmail.com',
  'googlemail.de': 'googlemail.com',
};

/** Misspelled top-level domains. `.co` is left alone: it's Colombia. */
const TLD_TYPOS: Record<string, string> = {
  con: 'com',
  cmo: 'com',
  cm: 'com',
  om: 'com',
  comm: 'com',
  vom: 'com',
  xom: 'com',
  dee: 'de',
  ed: 'de',
  dd: 'de',
  ne: 'net',
  nte: 'net',
  ogr: 'org',
};

/**
 * Optimal string alignment distance: Levenshtein plus swapping two adjacent
 * characters counting as one edit, so "googelmail" is 1 away from "googlemail".
 */
function editDistance(a: string, b: string): number {
  const d = Array.from({length: a.length + 1}, (_, i) =>
    Array.from({length: b.length + 1}, (_, j) =>
      i === 0 ? j : j === 0 ? i : 0,
    ),
  );
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(
        d[i - 1][j] + 1,
        d[i][j - 1] + 1,
        d[i - 1][j - 1] + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}

function suggestDomain(domain: string): string | null {
  if (PROVIDERS.includes(domain) || LOOKALIKES.has(domain)) {
    return null;
  }
  if (KNOWN_TYPOS[domain]) {
    return KNOWN_TYPOS[domain];
  }

  let best = PROVIDERS[0];
  let bestDistance = Infinity;
  for (const provider of PROVIDERS) {
    const distance = editDistance(domain, provider);
    if (distance < bestDistance) {
      best = provider;
      bestDistance = distance;
    }
  }
  // Short domains are a single edit away from lots of real ones (fb.com vs
  // me.com), so only allow a second edit for longer ones.
  const maxDistance = domain.length > 8 ? 2 : 1;
  if (bestDistance <= maxDistance) {
    return best;
  }

  const dot = domain.lastIndexOf('.');
  const tld = domain.slice(dot + 1);
  if (dot > 0 && TLD_TYPOS[tld]) {
    return `${domain.slice(0, dot)}.${TLD_TYPOS[tld]}`;
  }
  return null;
}

/**
 * Returns a corrected address when the domain looks like a typo of a common
 * provider or TLD ("max@gmial.com" → "max@gmail.com"), otherwise null.
 * Meant as a dismissible hint, not a validation error: it will occasionally
 * flag a real domain.
 */
export function suggestEmail(email: string): string | null {
  const trimmed = email.trim();
  const at = trimmed.lastIndexOf('@');
  if (at < 1 || at === trimmed.length - 1) {
    return null;
  }
  const domain = trimmed.slice(at + 1).toLowerCase();
  const suggestion = suggestDomain(domain);
  return suggestion ? `${trimmed.slice(0, at)}@${suggestion}` : null;
}
