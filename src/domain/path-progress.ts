import { z } from 'zod';

import { sumHours } from './effort.ts';
import { PathStepNotFoundError } from './errors.ts';
import { type PathVersion, pathStepSchema, pathVersionSchema } from './learning-path.ts';
import { type Level, NO_LEVEL } from './levels.ts';
import { type SkillProfile, createLevelLookup } from './skill-profile.ts';
import { type SkillId, skillIdSchema } from './skill.ts';

export const STEP_STATES = ['open', 'done'] as const;

export const trackedStepSchema = pathStepSchema.extend({ state: z.enum(STEP_STATES) });

export type TrackedStep = z.infer<typeof trackedStepSchema>;

export const pathProgressSchema = pathVersionSchema.extend({
  steps: z.array(trackedStepSchema),
  nextStep: skillIdSchema.nullable(),
  remainingHours: z.int().nonnegative(),
});

export type PathProgress = z.infer<typeof pathProgressSchema>;

export interface ReachedLevel {
  readonly skillId: SkillId;
  readonly level: Level;
}

// A stored version never changes. What is done comes from the profile: a step is done when the
// profile holds its skill at the step's target level or higher (docs/domain.md section 9). So
// progress is kept by skill id, and the stored hours stay the hours the version was planned with.
export function trackProgress(
  version: PathVersion,
  profile: Pick<SkillProfile, 'skills'>,
): PathProgress {
  const levelOf = createLevelLookup(profile);
  const steps = version.steps.map((step) => ({
    ...step,
    state: levelOf(step.skillId) >= step.toLevel ? ('done' as const) : ('open' as const),
  }));
  const openSteps = steps.filter(({ state }) => state === 'open');
  return {
    ...version,
    steps,
    nextStep: openSteps[0]?.skillId ?? null,
    remainingHours: sumHours(openSteps),
  };
}

// The level the skill reaches when its step is done: never lower than the profile has it now,
// so finishing a step cannot take a skill back down.
export function levelReachedByStep(
  version: PathVersion,
  skillId: SkillId,
  profile: Pick<SkillProfile, 'skills'>,
): ReachedLevel {
  const step = version.steps.find((candidate) => candidate.skillId === skillId);
  if (step === undefined) throw new PathStepNotFoundError(skillId, version.version);
  const currentLevel = createLevelLookup(profile)(skillId);
  // The NO_LEVEL check changes nothing at run time, because 0 is below every target. It narrows
  // the level that is kept from LevelOrNone to Level for the type checker.
  return {
    skillId,
    level: currentLevel === NO_LEVEL || currentLevel < step.toLevel ? step.toLevel : currentLevel,
  };
}
