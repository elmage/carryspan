import { z } from 'zod';

import { gapStepSchema } from './gap-analysis.ts';
import { type LearningPath, type PathStep, pathStepSchema } from './learning-path.ts';
import type { PathProgress, TrackedStep } from './path-progress.ts';
import { type SkillId, skillIdSchema } from './skill.ts';

const REMOVAL_REASONS = ['excluded', 'not-in-goal'] as const;

// What a step asks of the user: where from, where to and how long (docs/domain.md section 9).
// Taken from the gap step, which owns these rules, so the two cannot drift apart.
const stepTermsSchema = gapStepSchema.pick({ fromLevel: true, toLevel: true, hours: true });

export type StepTerms = z.infer<typeof stepTermsSchema>;

export const pathDiffSchema = z.object({
  added: z.array(pathStepSchema),
  removed: z.array(z.object({ step: pathStepSchema, reason: z.enum(REMOVAL_REASONS) })),
  completed: z.array(pathStepSchema),
  changed: z.array(
    z.object({ skillId: skillIdSchema, before: stepTermsSchema, after: stepTermsSchema }),
  ),
  moved: z.array(
    z.object({
      skillId: skillIdSchema,
      fromPosition: z.int().positive(),
      toPosition: z.int().positive(),
    }),
  ),
  remainingHoursBefore: z.int().nonnegative(),
  remainingHoursAfter: z.int().nonnegative(),
  nextStepBefore: skillIdSchema.nullable(),
  nextStepAfter: skillIdSchema.nullable(),
});

export type PathDiff = z.infer<typeof pathDiffSchema>;

// A skill that is a step in both versions: how it stood before, and how it stands now.
interface SharedStep {
  readonly before: TrackedStep;
  readonly after: PathStep;
}

// Compares the old version as it stands now (its steps tracked against the profile) with the
// new plan, by skill id (docs/domain.md section 9). Added, changed and moved follow the new
// version; removed and completed follow the old one.
export function diffPathVersions(
  previous: PathProgress,
  next: LearningPath,
  excludedSkillIds: readonly SkillId[],
): PathDiff {
  const previousBySkillId = new Map(previous.steps.map((step) => [step.skillId, step]));
  const nextSkillIds = new Set(next.steps.map(({ skillId }) => skillId));
  const sharedSteps = next.steps.flatMap((after) => {
    const before = previousBySkillId.get(after.skillId);
    return before === undefined ? [] : [{ before, after }];
  });
  const stepsNotInNext = previous.steps.filter(({ skillId }) => !nextSkillIds.has(skillId));
  const excluded = new Set(excludedSkillIds);
  return {
    added: next.steps.filter(({ skillId }) => !previousBySkillId.has(skillId)),
    // A step the profile finished is completed, even when the user also excluded it. Any other
    // step missing from the next version is removed.
    removed: stepsNotInNext
      .filter(({ state }) => state === 'open')
      .map((step) => ({
        step: toPathStep(step),
        reason: excluded.has(step.skillId) ? ('excluded' as const) : ('not-in-goal' as const),
      })),
    completed: stepsNotInNext.filter(({ state }) => state === 'done').map(toPathStep),
    changed: findChangedSteps(sharedSteps),
    moved: findMovedSteps(sharedSteps),
    remainingHoursBefore: previous.remainingHours,
    remainingHoursAfter: next.totalHours,
    nextStepBefore: previous.nextStep,
    nextStepAfter: next.steps[0]?.skillId ?? null,
  };
}

// The diff reports a finished step as the path step it was stored as, without the state, which
// belongs to the tracking and not to the stored step. Every field is named, so the compiler
// refuses this function when PathStep gains one.
function toPathStep(step: TrackedStep): PathStep {
  const { skillId, fromLevel, toLevel, hours, origin, requiredBy, position, brief } = step;
  return { skillId, fromLevel, toLevel, hours, origin, requiredBy, position, brief };
}

function termsOf({ fromLevel, toLevel, hours }: StepTerms): StepTerms {
  return { fromLevel, toLevel, hours };
}

function haveSameTerms(first: StepTerms, second: StepTerms): boolean {
  return (
    first.fromLevel === second.fromLevel &&
    first.toLevel === second.toLevel &&
    first.hours === second.hours
  );
}

function findChangedSteps(sharedSteps: readonly SharedStep[]): PathDiff['changed'] {
  return sharedSteps
    .filter(({ before, after }) => !haveSameTerms(before, after))
    .map(({ before, after }) => ({
      skillId: after.skillId,
      before: termsOf(before),
      after: termsOf(after),
    }));
}

// Moved is a change of rank among the steps both versions share: steps that were added, removed
// or completed are left out of the count, so a step is not "moved" only because the steps ahead
// of it are gone. The positions reported are those of the full versions, for display.
function findMovedSteps(sharedSteps: readonly SharedStep[]): PathDiff['moved'] {
  const previousRankBySkillId = new Map(
    sharedSteps
      .toSorted((first, second) => first.before.position - second.before.position)
      .map(({ after }, rank) => [after.skillId, rank]),
  );
  return sharedSteps
    .filter(({ after }, rank) => previousRankBySkillId.get(after.skillId) !== rank)
    .map(({ before, after }) => ({
      skillId: after.skillId,
      fromPosition: before.position,
      toPosition: after.position,
    }));
}
