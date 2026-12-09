import { describe, expect, it } from 'vitest';

import { toTargetEntries } from '../../../web/src/lib/suggested-targets.ts';

describe('toTargetEntries', () => {
  it('keeps the skills, their levels and their order', () => {
    const entries = toTargetEntries([
      { skillId: 1319, level: 3 },
      { skillId: 75, level: 2 },
    ]);

    expect(entries).toEqual([
      { skillId: 1319, level: 3 },
      { skillId: 75, level: 2 },
    ]);
  });

  it('keeps the first level of a skill that is suggested twice, as section 2 holds a skill once', () => {
    const entries = toTargetEntries([
      { skillId: 75, level: 2 },
      { skillId: 1319, level: 3 },
      { skillId: 75, level: 4 },
    ]);

    expect(entries).toEqual([
      { skillId: 75, level: 2 },
      { skillId: 1319, level: 3 },
    ]);
  });

  it('copies each entry, so the list in section 2 shares nothing with the answer', () => {
    const suggested = [{ skillId: 75, level: 2 }] as const;

    const [entry] = toTargetEntries(suggested);

    expect(entry).toEqual(suggested[0]);
    expect(entry).not.toBe(suggested[0]);
  });

  it('answers an empty list for no suggestions', () => {
    expect(toTargetEntries([])).toEqual([]);
  });
});
