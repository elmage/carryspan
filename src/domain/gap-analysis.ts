import { z } from 'zod';

import { assertSkillIdsMatchGraph } from './assert-skill-ids-match-graph.ts';
import { LARGE_PLAN_HOURS, type LevelLookup, estimateHours } from './effort.ts';
import { type Level, NO_LEVEL, levelOrNoneSchema, levelSchema } from './levels.ts';
import {
  type PlanWarning,
  createWarning,
  planWarningSchema,
  sortWarnings,
} from './plan-warning.ts';
import type { SkillGraph } from './skill-graph.ts';
import type { SkillProfile } from './skill-profile.ts';
import { type Prerequisite, type SkillId, skillIdSchema } from './skill.ts';

// What the goal asks for (docs/domain.md section 4). Skills the user adds are more targets;
// skills the user removes are exclusions, which also keep them out as prerequisites.
export const goalSkillsSchema = z.object({
  targets: z.array(z.object({ skillId: skillIdSchema, level: levelSchema })),
  excludedSkillIds: z.array(skillIdSchema),
});

export type GoalSkills = z.infer<typeof goalSkillsSchema>;

const GAP_STEP_ORIGINS = ['goal', 'prerequisite'] as const;

export const gapStepSchema = z.object({
  skillId: skillIdSchema,
  fromLevel: levelOrNoneSchema,
  toLevel: levelSchema,
  hours: z.int().nonnegative(),
  origin: z.enum(GAP_STEP_ORIGINS),
  // The gap skills with an unmet edge to this one, ascending.
  requiredBy: z.array(skillIdSchema),
});

export type GapStep = z.infer<typeof gapStepSchema>;

export const gapAnalysisSchema = z.object({
  steps: z.array(gapStepSchema),
  alreadyMet: z.array(skillIdSchema),
  warnings: z.array(planWarningSchema),
});

export type GapAnalysis = z.infer<typeof gapAnalysisSchema>;

export function analyzeGap(
  profile: Pick<SkillProfile, 'skills'>,
  goal: GoalSkills,
  graph: SkillGraph,
): GapAnalysis {
  assertGoalMatchesGraph(goal, graph);
  const context = createContext(profile, goal, graph);
  const chosenLevels = chooseLevels(goal, context);
  const { gapLevels, alreadyMet } = splitByProfile(
    closeOverPrerequisites(chosenLevels, context),
    context,
  );
  const steps = buildSteps(gapLevels, chosenLevels, context);
  return {
    steps,
    alreadyMet,
    warnings: sortWarnings([
      ...stepWarnings(steps, chosenLevels, context),
      ...wholeGapWarnings(steps, alreadyMet),
    ]),
  };
}

type RequiredLevels = ReadonlyMap<SkillId, Level>;
type RequiredLevel = readonly [SkillId, Level];

interface GapSplit {
  readonly gapLevels: readonly RequiredLevel[];
  readonly alreadyMet: SkillId[];
}

interface GapContext {
  readonly graph: SkillGraph;
  readonly levelOf: LevelLookup;
  readonly excludedSkillIds: ReadonlySet<SkillId>;
}

// Every id must be in the graph and listed once per list. A skill that is both a target and
// excluded is not an error: the exclusion wins (docs/domain.md section 7).
function assertGoalMatchesGraph(goal: GoalSkills, graph: SkillGraph): void {
  assertSkillIdsMatchGraph(
    [
      { noun: 'target skill', skillIds: goal.targets.map(({ skillId }) => skillId) },
      { noun: 'excluded skill', skillIds: goal.excludedSkillIds },
    ],
    graph,
  );
}

function createContext(
  profile: Pick<SkillProfile, 'skills'>,
  goal: GoalSkills,
  graph: SkillGraph,
): GapContext {
  const profileLevels = new Map<SkillId, Level>(
    profile.skills.map(({ skillId, level }) => [skillId, level]),
  );
  return {
    graph,
    levelOf: (skillId) => profileLevels.get(skillId) ?? NO_LEVEL,
    excludedSkillIds: new Set(goal.excludedSkillIds),
  };
}

// The user wins: an excluded skill leaves the goal even when it is also a target.
function chooseLevels(goal: GoalSkills, context: GapContext): RequiredLevels {
  return new Map(
    goal.targets
      .filter(({ skillId }) => !context.excludedSkillIds.has(skillId))
      .map(({ skillId, level }) => [skillId, level]),
  );
}

function isBelowRequiredLevel(
  skillId: SkillId,
  requiredLevel: Level,
  context: GapContext,
): boolean {
  return context.levelOf(skillId) < requiredLevel;
}

// Both ascending by skill id.
function splitByProfile(required: RequiredLevels, context: GapContext): GapSplit {
  const sorted = [...required].toSorted(([first], [second]) => first - second);
  return {
    gapLevels: sorted.filter(([skillId, level]) => isBelowRequiredLevel(skillId, level, context)),
    alreadyMet: sorted
      .filter(([skillId, level]) => !isBelowRequiredLevel(skillId, level, context))
      .map(([skillId]) => skillId),
  };
}

function buildSteps(
  gapLevels: readonly RequiredLevel[],
  chosenLevels: RequiredLevels,
  context: GapContext,
): GapStep[] {
  const dependents = dependentsByPrerequisite(
    gapLevels.map(([skillId]) => skillId),
    context,
  );
  return gapLevels.map(([skillId, toLevel]) => {
    const fromLevel = context.levelOf(skillId);
    return {
      skillId,
      fromLevel,
      toLevel,
      hours: estimateHours({ skillId, fromLevel, toLevel }, context.levelOf, context.graph),
      origin: chosenLevels.has(skillId) ? 'goal' : 'prerequisite',
      requiredBy: dependents.get(skillId) ?? [],
    };
  });
}

function unmetPrerequisites(skillId: SkillId, context: GapContext): readonly Prerequisite[] {
  return context.graph
    .getPrerequisites(skillId)
    .filter((prerequisite) => context.levelOf(prerequisite.skillId) < prerequisite.minimumLevel);
}

// The edges that add or raise a step and order the path.
function keptUnmetPrerequisites(skillId: SkillId, context: GapContext): readonly Prerequisite[] {
  return unmetPrerequisites(skillId, context).filter(
    (prerequisite) => !context.excludedSkillIds.has(prerequisite.skillId),
  );
}

// The edges the user overrode by excluding their skill: ignored, but reported.
function excludedUnmetPrerequisites(
  skillId: SkillId,
  context: GapContext,
): readonly Prerequisite[] {
  return unmetPrerequisites(skillId, context).filter((prerequisite) =>
    context.excludedSkillIds.has(prerequisite.skillId),
  );
}

// Repeats until no level changes. It ends: the overlay has no cycle (checked at start-up) and
// levels only rise, to 4 at most. A met skill is not expanded, but a later raise can reopen it,
// which is why one pass is not enough.
function closeOverPrerequisites(required: RequiredLevels, context: GapContext): RequiredLevels {
  const raised = raiseUnmetPrerequisites(required, context);
  return haveSameLevels(raised, required) ? required : closeOverPrerequisites(raised, context);
}

function raiseUnmetPrerequisites(required: RequiredLevels, context: GapContext): RequiredLevels {
  return [...required]
    .filter(([skillId, level]) => isBelowRequiredLevel(skillId, level, context))
    .flatMap(([skillId]) => keptUnmetPrerequisites(skillId, context))
    .reduce(
      (levels, { skillId, minimumLevel }) =>
        levels.set(skillId, higherLevel(levels.get(skillId), minimumLevel)),
      new Map(required),
    );
}

function higherLevel(current: Level | undefined, needed: Level): Level {
  return current === undefined || needed > current ? needed : current;
}

function haveSameLevels(first: RequiredLevels, second: RequiredLevels): boolean {
  return (
    first.size === second.size &&
    [...first].every(([skillId, level]) => second.get(skillId) === level)
  );
}

// gapSkillIds is ascending, so each list of dependents is ascending as well.
function dependentsByPrerequisite(
  gapSkillIds: readonly SkillId[],
  context: GapContext,
): ReadonlyMap<SkillId, SkillId[]> {
  const edges = gapSkillIds.flatMap((dependentId) =>
    keptUnmetPrerequisites(dependentId, context).map(({ skillId }) => ({
      prerequisiteId: skillId,
      dependentId,
    })),
  );
  return new Map(
    [...Map.groupBy(edges, ({ prerequisiteId }) => prerequisiteId)].map(([skillId, group]) => [
      skillId,
      group.map(({ dependentId }) => dependentId),
    ]),
  );
}

// Warnings about single steps, read from the final gap only (docs/domain.md section 7).
function stepWarnings(
  steps: readonly GapStep[],
  chosenLevels: RequiredLevels,
  context: GapContext,
): PlanWarning[] {
  const gapSkillIds = new Set(steps.map(({ skillId }) => skillId));
  const isRaised = ({ skillId, toLevel }: GapStep): boolean => {
    const chosenLevel = chosenLevels.get(skillId);
    return chosenLevel !== undefined && toLevel > chosenLevel;
  };
  return [
    ...steps
      .filter(({ origin }) => origin === 'prerequisite')
      .map(({ skillId }) => createWarning('prerequisite-added', [skillId])),
    ...steps.filter(isRaised).map(({ skillId }) => createWarning('target-raised', [skillId])),
    ...steps.flatMap(({ skillId }) =>
      excludedUnmetPrerequisites(skillId, context).map((prerequisite) =>
        createWarning('excluded-prerequisite', [skillId, prerequisite.skillId]),
      ),
    ),
    ...steps
      .filter(({ skillId }) => isFamilyNotKnown(skillId, gapSkillIds, context))
      .map(({ skillId }) => createWarning('family-not-known', [skillId])),
  ];
}

// The parent is a soft hint, never a step: an unknown family is worth saying, not adding.
function isFamilyNotKnown(
  skillId: SkillId,
  gapSkillIds: ReadonlySet<SkillId>,
  context: GapContext,
): boolean {
  const parent = context.graph.getParent(skillId);
  return parent !== null && context.levelOf(parent.id) === NO_LEVEL && !gapSkillIds.has(parent.id);
}

function wholeGapWarnings(
  steps: readonly GapStep[],
  alreadyMet: readonly SkillId[],
): PlanWarning[] {
  const totalHours = steps.reduce((sum, { hours }) => sum + hours, 0);
  return [
    ...(totalHours > LARGE_PLAN_HOURS ? [createWarning('large-plan')] : []),
    ...(steps.length === 0 && alreadyMet.length > 0 ? [createWarning('goal-already-met')] : []),
  ];
}
