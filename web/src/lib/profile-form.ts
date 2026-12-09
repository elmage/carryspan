import {
  MAXIMUM_DAILY_MINUTES,
  MAXIMUM_GOAL_TEXT_LENGTH,
  MINIMUM_DAILY_MINUTES,
  type SkillProfile,
} from '../../../src/domain/skill-profile.ts';
import { createSkillProfileBodySchema } from '../../../src/http/schemas/skill-profile.ts';
import type { FormResult } from './form-result.ts';
import { SKILL_AND_LEVEL_PROBLEM } from './skill-list.ts';

export type SkillEntry = SkillProfile['skills'][number];

export interface SkillEntryInput {
  readonly skillId: number;
  readonly level: number;
  readonly years: string;
}

export interface ProfileFormValues {
  readonly goalType: string;
  readonly goalText: string;
  readonly dailyMinutes: string;
  readonly skills: readonly SkillEntry[];
}

interface Issue {
  readonly path: readonly PropertyKey[];
  readonly message: string;
}

const YEARS_PROBLEM = 'Years of experience must be a number, 0 or more.';
const GOAL_TYPE_PROBLEM = 'Choose a goal type.';
const GOAL_TEXT_PROBLEM = `Describe your goal in 1 to ${String(MAXIMUM_GOAL_TEXT_LENGTH)} characters.`;
const DAILY_MINUTES_PROBLEM = `Daily minutes must be a whole number from ${String(MINIMUM_DAILY_MINUTES)} to ${String(MAXIMUM_DAILY_MINUTES)}.`;

const PROBLEM_BY_PATH = new Map([
  ['goal.type', GOAL_TYPE_PROBLEM],
  ['goal.text', GOAL_TEXT_PROBLEM],
  ['dailyMinutes', DAILY_MINUTES_PROBLEM],
]);

const WHOLE_NUMBER = /^\d+$/;
const DECIMAL_NUMBER = /^\d+(?:\.\d+)?$/;

const skillEntrySchema = createSkillProfileBodySchema.shape.skills.element;

// Number() alone reads '', '0x10' and '1e3' as numbers, so the text must match first. Anything
// else becomes NaN, which the schema refuses.
function readNumber(text: string, pattern: RegExp): number {
  const trimmed = text.trim();
  return pattern.test(trimmed) ? Number(trimmed) : Number.NaN;
}

export function parseSkillEntry({
  skillId,
  level,
  years,
}: SkillEntryInput): FormResult<SkillEntry> {
  const yearsOfExperience = readNumber(years, DECIMAL_NUMBER);
  if (Number.isNaN(yearsOfExperience)) {
    return { ok: false, problems: [YEARS_PROBLEM] };
  }
  const parsed = skillEntrySchema.safeParse({ skillId, level, yearsOfExperience });
  return parsed.success
    ? { ok: true, value: parsed.data }
    : { ok: false, problems: [SKILL_AND_LEVEL_PROBLEM] };
}

export function buildProfile(form: ProfileFormValues): FormResult<SkillProfile> {
  const parsed = createSkillProfileBodySchema.safeParse({
    skills: form.skills,
    goal: { type: form.goalType, text: form.goalText },
    dailyMinutes: readNumber(form.dailyMinutes, WHOLE_NUMBER),
  });
  if (parsed.success) {
    return { ok: true, value: parsed.data };
  }
  return { ok: false, problems: [...new Set(parsed.error.issues.map(describeIssue))] };
}

// The schema's own messages read as developer text ("Too small: expected number to be >=15"),
// so the fields a user types in get a sentence of their own.
function describeIssue({ path, message }: Issue): string {
  const key = path.map(String).join('.');
  return PROBLEM_BY_PATH.get(key) ?? `${key}: ${message}`;
}
