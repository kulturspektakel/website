import {describe, expect, test} from 'vitest';
import {capToDevice, deviceName, utf8Length} from './deviceLimits';

describe('deviceName', () => {
  const name = deviceName(20);

  test('counts UTF-8 bytes, so an umlaut takes two', () => {
    expect(utf8Length('Käse')).toBe(5);
    expect(name.safeParse('a'.repeat(20)).success).toBe(true);
    expect(name.safeParse('ä'.repeat(10)).success).toBe(true);
    expect(name.safeParse(`${'a'.repeat(19)}ä`).success).toBe(false);
  });

  test('trims before counting and requires a name', () => {
    expect(name.parse(`  ${'a'.repeat(20)}  `)).toBe('a'.repeat(20));
    expect(name.safeParse('   ').success).toBe(false);
  });
});

describe('capToDevice', () => {
  const serial = (n: number) => Uint8Array.of(0x11, 0, 0, 0, 0, 0, n);

  test('keeps the highest ranked serials, sorted by serial', () => {
    expect(capToDevice([serial(3), serial(1), serial(2)], 2)).toEqual({
      kept: [serial(1), serial(3)],
      dropped: 1,
    });
  });

  test('leaves a list within the limit alone', () => {
    expect(capToDevice([serial(2), serial(1)], 30)).toEqual({
      kept: [serial(1), serial(2)],
      dropped: 0,
    });
  });
});
