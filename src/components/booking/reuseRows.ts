export type RowCache<Inputs, Row> = Map<string, {inputs: Inputs; row: Row}>;

// Builds a row per item, but hands back last pass's row object for an id whose
// inputs are unchanged, so memoized consumers can skip it. Inputs compare by
// value rather than identity: TanStack DB swaps in a new object for every row a
// sync batch touches, and a Realtime snapshot reset re-delivers all of them.
// Returns the rows in item order and the cache for the next pass (holding only
// the ids seen now).
export function reuseRows<Inputs, Row>(
  previous: RowCache<Inputs, Row>,
  items: Iterable<[id: string, inputs: Inputs]>,
  build: (inputs: Inputs) => Row,
) {
  const cache: RowCache<Inputs, Row> = new Map();
  const rows: Row[] = [];
  for (const [id, inputs] of items) {
    const cached = previous.get(id);
    const entry =
      cached && sameValue(cached.inputs, inputs)
        ? cached
        : {inputs, row: build(inputs)};
    cache.set(id, entry);
    rows.push(entry.row);
  }
  return {rows, cache};
}

// Structural equality for plain data: primitives, Dates, arrays and plain
// objects (own enumerable keys). Short-circuits on identity at every level.
export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) {
    return true;
  }
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) {
    return false;
  }
  if (a instanceof Date || b instanceof Date) {
    return (
      a instanceof Date && b instanceof Date && a.getTime() === b.getTime()
    );
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((x, i) => sameValue(x, b[i]))
    );
  }
  const aKeys = Object.keys(a);
  return (
    aKeys.length === Object.keys(b).length &&
    aKeys.every(
      (k) =>
        Object.hasOwn(b, k) &&
        sameValue(
          (a as Record<string, unknown>)[k],
          (b as Record<string, unknown>)[k],
        ),
    )
  );
}
