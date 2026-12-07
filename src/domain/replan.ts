import { isDeepStrictEqual } from 'node:util';

import type { GoalSkills } from './gap-analysis.ts';
import { type LearningPath, type PathVersion, planLearningPath } from './learning-path.ts';
import { type PathDiff, diffPathVersions } from './path-diff.ts';
import { trackProgress } from './path-progress.ts';
import type { SkillGraph } from './skill-graph.ts';
import type { SkillProfile } from './skill-profile.ts';

const FIRST_VERSION = 1;

export interface ReplanResult {
  // The version the caller keeps: the new one, or the previous one when nothing changed.
  readonly version: PathVersion;
  // null for the first version, which has nothing to compare with.
  readonly diff: PathDiff | null;
  // False when the plan is the same as the previous version, so nothing is to be stored.
  readonly isNewVersion: boolean;
}

// Plans from scratch and compares with the previous version (docs/domain.md section 9). Progress
// is kept by skill id without being stored: a finished skill is known at its target level in the
// profile, so the new plan leaves it out, and it comes back only if the goal now asks for more.
export function replanPath(
  previous: PathVersion | undefined,
  profile: Pick<SkillProfile, 'skills'>,
  goal: GoalSkills,
  graph: SkillGraph,
): ReplanResult {
  const path = planLearningPath(profile, goal, graph);
  if (previous === undefined) {
    return { version: { version: FIRST_VERSION, ...path }, diff: null, isNewVersion: true };
  }
  const diff = diffPathVersions(trackProgress(previous, profile), path, goal.excludedSkillIds);
  return isSamePlan(previous, path)
    ? { version: previous, diff, isNewVersion: false }
    : { version: { version: previous.version + 1, ...path }, diff, isNewVersion: true };
}

// Every field of every step and every warning, the brief included: a plan that reads differently
// is a new version. A missed day changes nothing, because nothing here reads a clock.
function isSamePlan(previous: PathVersion, path: LearningPath): boolean {
  return (
    isDeepStrictEqual(previous.steps, path.steps) &&
    isDeepStrictEqual(previous.warnings, path.warnings)
  );
}
