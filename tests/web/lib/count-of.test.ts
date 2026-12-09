import { describe, expect, it } from 'vitest';

import { countOf } from '../../../web/src/lib/count-of.ts';

describe('countOf', () => {
  it('uses the singular for exactly one', () => {
    expect(countOf(1, 'hour')).toBe('1 hour');
  });

  it.each([0, 2, 40])('uses the plural for %s', (count) => {
    expect(countOf(count, 'hour')).toBe(`${String(count)} hours`);
  });
});
