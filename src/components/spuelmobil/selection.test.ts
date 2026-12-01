import {describe, expect, it} from 'vitest';
import {pickDay} from './selection';

// Day 3 is booked.
const isBooked = (i: number) => i === 3;

describe('pickDay', () => {
  it('extends a single day to a range, then starts over', () => {
    const one = pickDay(null, 5, isBooked);
    expect(one).toEqual({start: 5, end: 5});
    const range = pickDay(one, 8, isBooked);
    expect(range).toEqual({start: 5, end: 8});
    expect(pickDay(range, 10, isBooked)).toEqual({start: 10, end: 10});
  });

  it('grows a range by an adjacent day on either side', () => {
    const range = {start: 5, end: 8};
    expect(pickDay(range, 9, isBooked)).toEqual({start: 5, end: 9});
    expect(pickDay(range, 4, isBooked)).toEqual({start: 4, end: 8});
    // Not adjacent: starts over.
    expect(pickDay(range, 10, isBooked)).toEqual({start: 10, end: 10});
    // A booked neighbour can't be added.
    const nextToBooked = {start: 4, end: 6};
    expect(pickDay(nextToBooked, 3, isBooked)).toBe(nextToBooked);
  });

  it('never selects across or onto a booked day', () => {
    const one = pickDay(null, 1, isBooked);
    expect(pickDay(one, 5, isBooked)).toEqual({start: 5, end: 5});
    expect(pickDay(one, 3, isBooked)).toBe(one);
  });
});
