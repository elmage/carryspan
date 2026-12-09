import { describe, expect, it } from 'vitest';

import {
  type ProfileFormValues,
  buildProfile,
  parseSkillEntry,
} from '../../../web/src/lib/profile-form.ts';

const YEARS_PROBLEM = 'Years of experience must be a number, 0 or more.';
const MINUTES_PROBLEM = 'Daily minutes must be a whole number from 15 to 480.';
const GOAL_TEXT_PROBLEM = 'Describe your goal in 1 to 500 characters.';
const GOAL_TYPE_PROBLEM = 'Choose a goal type.';

const VALID_FORM: ProfileFormValues = {
  goalType: 'role',
  goalText: 'AI engineer building RAG apps',
  dailyMinutes: '60',
  skills: [{ skillId: 75, level: 2, yearsOfExperience: 1.5 }],
};

const withChange = (change: Partial<ProfileFormValues>): ProfileFormValues => ({
  ...VALID_FORM,
  ...change,
});

describe('parseSkillEntry', () => {
  it('reads the years text as a number', () => {
    expect(parseSkillEntry({ skillId: 75, level: 2, years: '1.5' })).toEqual({
      ok: true,
      value: { skillId: 75, level: 2, yearsOfExperience: 1.5 },
    });
  });

  it('accepts 0 years, for a skill the user has only just started', () => {
    expect(parseSkillEntry({ skillId: 75, level: 1, years: ' 0 ' })).toEqual({
      ok: true,
      value: { skillId: 75, level: 1, yearsOfExperience: 0 },
    });
  });

  it.each(['', '   ', 'abc', '-1', '1,5'])('refuses the years text %j', (years) => {
    expect(parseSkillEntry({ skillId: 75, level: 2, years })).toEqual({
      ok: false,
      problems: [YEARS_PROBLEM],
    });
  });

  it('refuses a level outside 1 to 4', () => {
    expect(parseSkillEntry({ skillId: 75, level: 5, years: '1' })).toEqual({
      ok: false,
      problems: ['Choose a skill and a level from 1 to 4.'],
    });
  });
});

describe('buildProfile', () => {
  it('builds the profile with the minutes as a number and the goal text trimmed', () => {
    const result = buildProfile(withChange({ goalText: '  AI engineer  ', dailyMinutes: ' 90 ' }));

    expect(result).toEqual({
      ok: true,
      value: {
        skills: [{ skillId: 75, level: 2, yearsOfExperience: 1.5 }],
        goal: { type: 'role', text: 'AI engineer' },
        dailyMinutes: 90,
      },
    });
  });

  it('accepts a profile with no skills: a skill with no row counts as level 0', () => {
    expect(buildProfile(withChange({ skills: [] })).ok).toBe(true);
  });

  it.each(['', '   '])('refuses the goal text %j', (goalText) => {
    expect(buildProfile(withChange({ goalText }))).toEqual({
      ok: false,
      problems: [GOAL_TEXT_PROBLEM],
    });
  });

  it('refuses a goal text over 500 characters', () => {
    expect(buildProfile(withChange({ goalText: 'a'.repeat(501) }))).toEqual({
      ok: false,
      problems: [GOAL_TEXT_PROBLEM],
    });
  });

  it('refuses a goal type that is not role, project or stack', () => {
    expect(buildProfile(withChange({ goalType: '' }))).toEqual({
      ok: false,
      problems: [GOAL_TYPE_PROBLEM],
    });
  });

  it.each(['14', '481', '', '  ', '60.5', 'abc'])(
    'refuses the daily minutes %j',
    (dailyMinutes) => {
      expect(buildProfile(withChange({ dailyMinutes }))).toEqual({
        ok: false,
        problems: [MINUTES_PROBLEM],
      });
    },
  );

  it('accepts the two ends of the daily minutes range', () => {
    expect(buildProfile(withChange({ dailyMinutes: '15' })).ok).toBe(true);
    expect(buildProfile(withChange({ dailyMinutes: '480' })).ok).toBe(true);
  });

  it('lists every problem at once, so the user fixes the form in one pass', () => {
    expect(buildProfile(withChange({ goalText: '', dailyMinutes: '5' }))).toEqual({
      ok: false,
      problems: [GOAL_TEXT_PROBLEM, MINUTES_PROBLEM],
    });
  });
});
