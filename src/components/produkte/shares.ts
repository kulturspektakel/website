/** One festival's number in a category, and what the tooltip says about it. */
export type ShareValue = {
  share: number;
  applications: number;
  detail: string;
};

/** A category with a value per festival (by event id). */
export type ShareRow = {
  key: string;
  label: string;
  /** An image before the label, e.g. a genre's icon. */
  icon?: string;
  values: Record<string, ShareValue | undefined>;
};

/** What the charts show: each festival's share of its total, or the count. */
export type ShareScale = 'share' | 'count';

/** A festival as a chart's row or column. */
export type ShareEvent = {id: string; label: string};

export const shareValue = (v: ShareValue | undefined, scale: ShareScale) =>
  (scale === 'share' ? v?.share : v?.applications) ?? 0;
