import { describe, expect, it } from 'vitest';

import { InvalidProfileError, UnknownSkillError } from '../../src/domain/errors.ts';
import { buildSkillGraph } from '../../src/domain/skill-graph.ts';
import {
  MAXIMUM_DAILY_MINUTES,
  MAXIMUM_GOAL_TEXT_LENGTH,
  MINIMUM_DAILY_MINUTES,
  type SkillProfile,
  assertProfileSkillsKnownAndUnique,
  createLevelLookup,
  skillProfileSchema,
} from '../../src/domain/skill-profile.ts';

const PYTHON = 75;
const JAVASCRIPT = 7;
const SQL = 92;
const UNKNOWN_ID = 999;

const GRAPH = buildSkillGraph(
  [
    { id: JAVASCRIPT, name: 'JavaScript', parent_id: null },
    { id: PYTHON, name: 'Python', parent_id: null },
    { id: SQL, name: 'SQL', parent_id: null },
  ],
  { version: 1, prerequisites: [] },
);

function validProfile() {
  return {
    skills: [
      { skillId: PYTHON, level: 4, yearsOfExperience: 6.5 },
      { skillId: JAVASCRIPT, level: 2, yearsOfExperience: 0 },
    ],
    goal: { type: 'role', text: 'AI engineer building RAG apps' },
    dailyMinutes: 60,
  };
}

// Where each problem sits, so a test fails when the input is rejected for another reason.
function rejectedPaths(input: unknown): string[] {
  const result = skillProfileSchema.safeParse(input);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));
}

describe('skillProfileSchema', () => {
  describe('accepts', () => {
    it('a profile with decimal years and a level of 1 to 4', () => {
      const profile = validProfile();

      expect(skillProfileSchema.parse(profile)).toEqual(profile);
    });

    it.each(['role', 'project', 'stack'])('the %s goal type', (type) => {
      const profile = { ...validProfile(), goal: { type, text: 'Learn Rust' } };

      expect(skillProfileSchema.parse(profile)).toEqual(profile);
    });

    it.each([1, 2, 3, 4])('level %i', (level) => {
      const profile = {
        ...validProfile(),
        skills: [{ skillId: PYTHON, level, yearsOfExperience: 1 }],
      };

      expect(skillProfileSchema.parse(profile)).toEqual(profile);
    });

    it('a profile with no skills', () => {
      const profile = { ...validProfile(), skills: [] };

      expect(skillProfileSchema.parse(profile)).toEqual(profile);
    });

    it.each([MINIMUM_DAILY_MINUTES, MAXIMUM_DAILY_MINUTES])('%i daily minutes', (dailyMinutes) => {
      const profile = { ...validProfile(), dailyMinutes };

      expect(skillProfileSchema.parse(profile)).toEqual(profile);
    });

    it('goal text of the maximum length', () => {
      const profile = {
        ...validProfile(),
        goal: { type: 'role', text: 'a'.repeat(MAXIMUM_GOAL_TEXT_LENGTH) },
      };

      expect(skillProfileSchema.parse(profile)).toEqual(profile);
    });

    it('goal text trimmed of surrounding whitespace', () => {
      const profile = { ...validProfile(), goal: { type: 'stack', text: '  learn Rust \n' } };

      expect(skillProfileSchema.parse(profile).goal.text).toBe('learn Rust');
    });
  });

  describe('rejects', () => {
    // 0 is never stored: an absent skill reads as 0 (docs/domain.md section 1).
    it.each([0, 5, -1, 2.5, '3'])('level %j', (level) => {
      const profile = {
        ...validProfile(),
        skills: [{ skillId: PYTHON, level, yearsOfExperience: 1 }],
      };

      expect(rejectedPaths(profile)).toEqual(['skills.0.level']);
    });

    it.each([-0.5, '2'])('years of experience %j', (yearsOfExperience) => {
      const profile = {
        ...validProfile(),
        skills: [{ skillId: PYTHON, level: 2, yearsOfExperience }],
      };

      expect(rejectedPaths(profile)).toEqual(['skills.0.yearsOfExperience']);
    });

    it.each([0, -3, 1.5, '75'])('skill id %j', (skillId) => {
      const profile = {
        ...validProfile(),
        skills: [{ skillId, level: 2, yearsOfExperience: 1 }],
      };

      expect(rejectedPaths(profile)).toEqual(['skills.0.skillId']);
    });

    it.each([
      ['empty', ''],
      ['only spaces', '   '],
      ['longer than the limit', 'a'.repeat(MAXIMUM_GOAL_TEXT_LENGTH + 1)],
    ])('goal text that is %s', (_description, text) => {
      const profile = { ...validProfile(), goal: { type: 'role', text } };

      expect(rejectedPaths(profile)).toEqual(['goal.text']);
    });

    it('a goal type that is not role, project or stack', () => {
      const profile = { ...validProfile(), goal: { type: 'hobby', text: 'Learn Rust' } };

      expect(rejectedPaths(profile)).toEqual(['goal.type']);
    });

    it.each([MINIMUM_DAILY_MINUTES - 1, MAXIMUM_DAILY_MINUTES + 1, 30.5, '60'])(
      '%j daily minutes',
      (dailyMinutes) => {
        const profile = { ...validProfile(), dailyMinutes };

        expect(rejectedPaths(profile)).toEqual(['dailyMinutes']);
      },
    );

    it.each(['skills', 'goal', 'dailyMinutes'])('a profile without %s', (missingKey) => {
      const profile = Object.fromEntries(
        Object.entries(validProfile()).filter(([key]) => key !== missingKey),
      );

      expect(rejectedPaths(profile)).toEqual([missingKey]);
    });
  });
});

function profileWithSkills(...skillIds: number[]): SkillProfile {
  return {
    skills: skillIds.map((skillId) => ({ skillId, level: 2, yearsOfExperience: 1 })),
    goal: { type: 'role', text: 'AI engineer building RAG apps' },
    dailyMinutes: 60,
  };
}

function checkAgainstGraph(profile: SkillProfile): void {
  assertProfileSkillsKnownAndUnique(profile, GRAPH);
}

describe('createLevelLookup', () => {
  const profile: Pick<SkillProfile, 'skills'> = {
    skills: [{ skillId: PYTHON, level: 3, yearsOfExperience: 2 }],
  };

  it('answers the level of a skill the profile holds', () => {
    const levelOf = createLevelLookup(profile);

    expect(levelOf(PYTHON)).toBe(3);
  });

  it('answers level 0 for a skill the profile has no row for', () => {
    const levelOf = createLevelLookup(profile);

    expect(levelOf(JAVASCRIPT)).toBe(0);
  });
});

describe('assertProfileSkillsKnownAndUnique', () => {
  it('accepts a profile whose skills are all in the graph and listed once', () => {
    expect(() => {
      checkAgainstGraph(profileWithSkills(PYTHON, JAVASCRIPT, SQL));
    }).not.toThrow();
  });

  it('accepts a profile with no skills', () => {
    expect(() => {
      checkAgainstGraph(profileWithSkills());
    }).not.toThrow();
  });

  it('throws UnknownSkillError for the first skill in the profile that is not in the graph', () => {
    const run = (): void => {
      checkAgainstGraph(profileWithSkills(PYTHON, UNKNOWN_ID, 888));
    };

    expect(run).toThrow(UnknownSkillError);
    expect(run).toThrow(
      expect.objectContaining({ name: 'UnknownSkillError', skillId: UNKNOWN_ID }),
    );
  });

  it('throws InvalidProfileError that lists each repeated skill once, ascending by id', () => {
    const run = (): void => {
      checkAgainstGraph(profileWithSkills(PYTHON, JAVASCRIPT, PYTHON, PYTHON, JAVASCRIPT));
    };

    expect(run).toThrow(
      expect.objectContaining({
        name: 'InvalidProfileError',
        issues: ['skill 7 is listed more than once', 'skill 75 is listed more than once'],
      }),
    );
    expect(run).toThrow(InvalidProfileError);
  });

  it('puts the issues in the message of the error', () => {
    const run = (): void => {
      checkAgainstGraph(profileWithSkills(PYTHON, PYTHON));
    };

    expect(run).toThrow('Invalid skill profile: skill 75 is listed more than once');
  });

  it('reports an unknown skill before a repeated one', () => {
    const run = (): void => {
      checkAgainstGraph(profileWithSkills(PYTHON, PYTHON, UNKNOWN_ID));
    };

    expect(run).toThrow(UnknownSkillError);
  });
});
