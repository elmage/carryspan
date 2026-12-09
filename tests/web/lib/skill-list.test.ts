import { describe, expect, it } from 'vitest';

import { addSkill, removeSkill } from '../../../web/src/lib/skill-list.ts';

const PYTHON = { skillId: 75, level: 2 };
const DOCKER = { skillId: 13, level: 1 };

describe('addSkill', () => {
  it('returns a new list with the item last and leaves the old list alone', () => {
    const before = [PYTHON];

    const result = addSkill(before, DOCKER);

    expect(result).toEqual({ ok: true, value: [PYTHON, DOCKER] });
    expect(before).toEqual([PYTHON]);
  });

  it('refuses a skill that is already in the list, whatever its level', () => {
    const result = addSkill([PYTHON], { skillId: 75, level: 4 });

    expect(result).toEqual({ ok: false, problems: ['That skill is already in the list.'] });
  });
});

describe('removeSkill', () => {
  it('returns a new list without the skill and leaves the old list alone', () => {
    const before = [PYTHON, DOCKER];

    expect(removeSkill(before, 75)).toEqual([DOCKER]);
    expect(before).toEqual([PYTHON, DOCKER]);
  });

  it('returns the same items when the skill is not in the list', () => {
    expect(removeSkill([PYTHON], 999)).toEqual([PYTHON]);
  });
});
