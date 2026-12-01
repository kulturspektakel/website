import {z} from 'zod';
import {formatCents} from './currency';

/**
 * What the kultcash devices accept in the config (`/api/kultcash/lists`), from
 * the firmware's nanopb options and constants. Going over a limit makes the
 * device reject the list or the whole config, so the server keeps to them.
 * nanopb counts strings in UTF-8 bytes: an umlaut takes two.
 */
export const DEVICE_LIMITS = {
  /** `DeviceConfig.name` */
  listNameBytes: 20,
  /** `Product.name` */
  productNameBytes: 30,
  /** `DeviceConfig.products` */
  productsPerList: 30,
  /** In cents: a cart total can be at most MAX_BALANCE. */
  maxProductPrice: 12_000,
  /** `AllLists.suspended_crew_cards` and `AllLists.privilege_tokens` */
  crewCardListEntries: 30,
  /** Each entry of the CrewCard lists: a card's UID. */
  serialBytes: 7,
  /** The encoded `AllLists` response. */
  responseBytes: 16_384,
} as const;

export function utf8Length(value: string): number {
  return new TextEncoder().encode(value).length;
}

/** A required name that fits the devices' `maxBytes`. */
export function deviceName(maxBytes: number) {
  return z
    .string()
    .trim()
    .min(1, 'Name erforderlich')
    .refine(
      (v) => utf8Length(v) <= maxBytes,
      `Zu lang für die Kassen: höchstens ${maxBytes} Bytes, Umlaute zählen doppelt`,
    );
}

export const maxProductPriceMessage = `Höchstens ${formatCents(DEVICE_LIMITS.maxProductPrice)}`;

/**
 * The first `limit` serials of a list ranked most important first, sorted by
 * serial so the config (and its checksum) only changes when the set does.
 */
export function capToDevice<T extends Uint8Array>(
  ranked: T[],
  limit: number,
): {kept: T[]; dropped: number} {
  return {
    kept: ranked.slice(0, limit).sort(compareBytes),
    dropped: Math.max(ranked.length - limit, 0),
  };
}

// Byte order, as Postgres sorts `bytea`. Not `Buffer.compare`: this module is
// also bundled for the browser (the product forms).
function compareBytes(a: Uint8Array, b: Uint8Array): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] !== b[i]) {
      return a[i] - b[i];
    }
  }
  return a.length - b.length;
}
