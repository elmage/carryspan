import { z } from 'zod';

import { writeBaselineBrief } from './baseline-brief.ts';
import { sumHours } from './effort.ts';
import { type GoalSkills, analyzeGap, gapStepSchema } from './gap-analysis.ts';
import { orderGapSteps } from './order-gap-steps.ts';
import { planWarningSchema } from './plan-warning.ts';
import type { SkillGraph } from './skill-graph.ts';
import type { SkillProfile } from './skill-profile.ts';

// A gap step with its place in the queue and the baseline brief (docs/domain.md sections 8
// and 9). The positions are 1-based and the next step is position 1.
export const pathStepSchema = gapStepSchema.extend({
  position: z.int().positive(),
  brief: z.string(),
});

export type PathStep = z.infer<typeof pathStepSchema>;

// A planned path before it is stored: a path version without its number (docs/domain.md
// section 9).
export const learningPathSchema = z.object({
  steps: z.array(pathStepSchema),
  totalHours: z.int().nonnegative(),
  warnings: z.array(planWarningSchema),
});

export type LearningPath = z.infer<typeof learningPathSchema>;

// A stored path, numbered from 1 per profile. Every step is open when the version is stored.
export const pathVersionSchema = learningPathSchema.extend({ version: z.int().positive() });

export type PathVersion = z.infer<typeof pathVersionSchema>;

// The no-LLM path: what the user sees whenever the LLM layer cannot personalize the plan.
export function planLearningPath(
  profile: Pick<SkillProfile, 'skills'>,
  goal: GoalSkills,
  graph: SkillGraph,
): LearningPath {
  const { steps, warnings } = analyzeGap(profile, goal, graph);
  const orderedSteps = orderGapSteps(steps, graph).map((step, index) => ({
    ...step,
    position: index + 1,
    brief: writeBaselineBrief(step, graph),
  }));
  return { steps: orderedSteps, totalHours: sumHours(orderedSteps), warnings };
}
