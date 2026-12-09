import { describe, expect, it } from 'vitest';

import { describeLevel, describeYears } from '../../../web/src/lib/describe-profile.ts';

describe('describeYears', () => {
  it('uses the singular for exactly one year', () => {
    expect(describeYears(1)).toBe('1 year');
  });

  it.each([
    [0, '0 years'],
    [1.5, '1.5 years'],
    [6, '6 years'],
  ])('uses the plural for %j', (years, expected) => {
    expect(describeYears(years)).toBe(expected);
  });
});

describe('describeLevel', () => {
  it('shows the name of the level and its number, so both the words and the scale are clear', () => {
    expect(describeLevel(1)).toBe('beginner (1)');
    expect(describeLevel(2)).toBe('intermediate (2)');
    expect(describeLevel(3)).toBe('advanced (3)');
    expect(describeLevel(4)).toBe('expert (4)');
  });
});
