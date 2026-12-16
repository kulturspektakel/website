import {describe, expect, it} from 'vitest';
import {reuseRows} from './reuseRows';

describe('reuseRows', () => {
  it('keeps rows whose inputs are value-equal and rebuilds changed ones', () => {
    const build = (inputs: {createdAt: Date; ratings: number[]}) => ({
      ...inputs,
    });
    const first = reuseRows(
      new Map(),
      [
        ['a', {createdAt: new Date(1), ratings: [3]}],
        ['b', {createdAt: new Date(2), ratings: [4]}],
      ],
      build,
    );
    // Fresh objects with equal values (as after a Realtime snapshot reset) for
    // `a`, a changed rating for `b`, and `c` is new.
    const second = reuseRows(
      first.cache,
      [
        ['a', {createdAt: new Date(1), ratings: [3]}],
        ['b', {createdAt: new Date(2), ratings: [4, 1]}],
        ['c', {createdAt: new Date(3), ratings: []}],
      ],
      build,
    );
    expect(second.rows[0]).toBe(first.rows[0]);
    expect(second.rows[1]).not.toBe(first.rows[1]);
    expect(second.rows[1].ratings).toEqual([4, 1]);
    expect([...second.cache.keys()]).toEqual(['a', 'b', 'c']);
  });
});
