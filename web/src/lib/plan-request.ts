import type { GoalSkills } from '../../../src/domain/gap-analysis.ts';
import type { PathDiff } from '../../../src/domain/path-diff.ts';
import type { PathProgress } from '../../../src/domain/path-progress.ts';
import { type PlannedPath, planPath } from './api.ts';
import { type ErrorView, toErrorView } from './error-view.ts';
import { type TargetEntry, buildGoalSkills } from './gap-form.ts';

export type PlanOutcome =
  | { readonly kind: 'planned'; readonly result: PlannedPath }
  // The goal is not ready to send: nothing was requested.
  | { readonly kind: 'invalid'; readonly problems: readonly string[] }
  | { readonly kind: 'failed'; readonly error: ErrorView };

export type PlanSender = (profileId: number, goal: GoalSkills) => Promise<PlannedPath>;

export interface ReplanSummary {
  readonly diff: PathDiff;
  readonly previousVersion: number;
  readonly version: number;
}

// The one request behind both "Plan path" and "Replan": the same goal, built the same way as the
// gap analysis builds it, sent to the same route. It never throws, so a handler only has to show
// the outcome.
export async function requestPlan(
  profileId: number,
  targets: readonly TargetEntry[],
  excludedSkillIds: readonly number[],
  send: PlanSender = planPath,
): Promise<PlanOutcome> {
  const built = buildGoalSkills(targets, excludedSkillIds);
  if (!built.ok) return { kind: 'invalid', problems: built.problems };
  try {
    return { kind: 'planned', result: await send(profileId, built.value) };
  } catch (error: unknown) {
    return { kind: 'failed', error: toErrorView(error) };
  }
}

// The diff is the API's answer to "what changed from the version before". The version before is
// the one on screen, so a plan with no path on screen to compare with has nothing to say.
export function summarizeReplan(
  previous: PathProgress | null,
  { path, diff }: PlannedPath,
): ReplanSummary | null {
  if (previous === null || diff === null) return null;
  return { diff, previousVersion: previous.version, version: path.version };
}
