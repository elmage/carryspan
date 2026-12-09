import type { GoalSkills } from '../../../src/domain/gap-analysis.ts';
import { goalSkillsBodySchema } from '../../../src/http/schemas/goal-skills.ts';
import type { FormResult } from './form-result.ts';
import { SKILL_AND_LEVEL_PROBLEM } from './skill-list.ts';

export type TargetEntry = GoalSkills['targets'][number];

export interface TargetInput {
  readonly skillId: number;
  readonly level: number;
}

const NO_TARGETS_PROBLEM = 'Pick at least one target skill.';

const targetSchema = goalSkillsBodySchema.shape.targets.element;

// A <select> hands back plain numbers; the API wants a skill id and a level from 1 to 4.
export function parseTarget(input: TargetInput): FormResult<TargetEntry> {
  const parsed = targetSchema.safeParse(input);
  return parsed.success
    ? { ok: true, value: parsed.data }
    : { ok: false, problems: [SKILL_AND_LEVEL_PROBLEM] };
}

export function withExclusion(
  excludedSkillIds: readonly number[],
  skillId: number,
  isExcluded: boolean,
): readonly number[] {
  if (!isExcluded) {
    return excludedSkillIds.filter((excludedId) => excludedId !== skillId);
  }
  return excludedSkillIds.includes(skillId) ? excludedSkillIds : [...excludedSkillIds, skillId];
}

// A target that is also excluded is sent as it is: the exclusion wins in the API, which reports
// it in the warnings. Excluded ids go out ascending, so the same ticks give the same request.
export function buildGoalSkills(
  targets: readonly TargetEntry[],
  excludedSkillIds: readonly number[],
): FormResult<GoalSkills> {
  if (targets.length === 0) {
    return { ok: false, problems: [NO_TARGETS_PROBLEM] };
  }
  return {
    ok: true,
    value: {
      targets: [...targets],
      excludedSkillIds: excludedSkillIds.toSorted((first, second) => first - second),
    },
  };
}
