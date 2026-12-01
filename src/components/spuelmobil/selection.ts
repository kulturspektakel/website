// Selection is a single contiguous run of available days — the Spülmobil is
// rented for a stretch of days, and a stretch can't have a booking in the
// middle. Days are indexes into the calendar's flat, sorted day list.
export type Selection = {start: number; end: number} | null;

/**
 * Applies a click (or Space/Enter) on day `index` to the current selection:
 * the first pick selects that one day, a second pick extends it to a range
 * (in either direction), and a pick on the day right before or after a range
 * grows it by that day. Any other pick starts over. A pick that would stretch
 * the range across a booked day starts over at the picked day instead.
 */
export function pickDay(
  selection: Selection,
  index: number,
  isBooked: (index: number) => boolean,
): Selection {
  if (isBooked(index)) {
    return selection;
  }
  if (selection == null) {
    return {start: index, end: index};
  }
  if (selection.start !== selection.end) {
    if (index === selection.start - 1) {
      return {start: index, end: selection.end};
    }
    if (index === selection.end + 1) {
      return {start: selection.start, end: index};
    }
    return {start: index, end: index};
  }
  const start = Math.min(selection.start, index);
  const end = Math.max(selection.start, index);
  for (let i = start; i <= end; i++) {
    if (isBooked(i)) {
      return {start: index, end: index};
    }
  }
  return {start, end};
}
