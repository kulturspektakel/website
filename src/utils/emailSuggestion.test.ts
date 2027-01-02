import {describe, expect, it} from 'vitest';
import {emailSchema, suggestEmail} from './emailSuggestion';

describe('suggestEmail', () => {
  it.each([
    ['max@gmail.con', 'max@gmail.com'],
    ['max@gmai.com', 'max@gmail.com'],
    ['max@gail.com', 'max@gmail.com'],
    ['max@hmail.com', 'max@gmail.com'],
    ['max@googelmail.com', 'max@googlemail.com'],
    ['max@hormail.de', 'max@hotmail.de'],
    ['max@hotamail.de', 'max@hotmail.de'],
    ['max@gmail.de', 'max@gmail.com'],
    ['booking@band.dd', 'booking@band.de'],
    ['booking@band.con', 'booking@band.com'],
    ['Max.Muster@GMX.DEE', 'Max.Muster@gmx.de'],
    [' max@gmial.com ', 'max@gmail.com'],
  ])('%s → %s', (input, expected) => {
    expect(suggestEmail(input)).toBe(expected);
  });

  it.each([
    'max@gmail.com',
    'max@gmx.de',
    'max@web.de',
    'max@o2online.de',
    'max@hotmail.it',
    'max@onweb.de',
    'max@fb.com',
    'booking@soundclectic-booking.de',
    'band@bullhead.porn',
    'management@lamaga.pe',
    'max@ani-booking',
    'max',
    'max@',
    '',
  ])('leaves %s alone', (input) => {
    expect(suggestEmail(input)).toBeNull();
  });
});

describe('emailSchema', () => {
  it('trims surrounding whitespace', () => {
    expect(emailSchema.parse('  max@gmail.com ')).toBe('max@gmail.com');
  });

  it('rejects invalid addresses', () => {
    expect(emailSchema.safeParse('max@gmail').success).toBe(false);
  });
});
