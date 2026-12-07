import { CyclicStepsError } from './errors.ts';
import type { GapStep } from './gap-analysis.ts';
import type { SkillGraph } from './skill-graph.ts';
import type { SkillId } from './skill.ts';

interface OrderContext {
  readonly graph: SkillGraph;
  readonly gapSkillIds: ReadonlySet<SkillId>;
  // What must come first for each step: the prerequisites with an unmet edge to it, in the gap.
  readonly prerequisiteIdsOf: ReadonlyMap<SkillId, readonly SkillId[]>;
  // How many gap steps depend on a step, directly or through other steps.
  readonly unlockCountOf: ReadonlyMap<SkillId, number>;
}

// Topological order by the Kahn method, with the tie-break key of docs/domain.md section 8. The
// edges are the requiredBy lists, which gap analysis builds from the unmet overlay edges that
// survive the exclusions.
export function orderGapSteps(steps: readonly GapStep[], graph: SkillGraph): readonly GapStep[] {
  return placeRemaining(steps, [], createContext(steps, graph));
}

function createContext(steps: readonly GapStep[], graph: SkillGraph): OrderContext {
  const dependentsOf = new Map(steps.map(({ skillId, requiredBy }) => [skillId, requiredBy]));
  const edges = steps.flatMap(({ skillId, requiredBy }) =>
    requiredBy.map((dependentId) => ({ prerequisiteId: skillId, dependentId })),
  );
  return {
    graph,
    gapSkillIds: new Set(steps.map(({ skillId }) => skillId)),
    prerequisiteIdsOf: new Map(
      [...Map.groupBy(edges, ({ dependentId }) => dependentId)].map(([dependentId, group]) => [
        dependentId,
        group.map(({ prerequisiteId }) => prerequisiteId),
      ]),
    ),
    unlockCountOf: new Map(
      steps.map(({ skillId }) => [skillId, reachableFrom([skillId], new Set(), dependentsOf).size]),
    ),
  };
}

// Walks one level of dependents at a time and stops at the steps it has seen, so a step reached
// by two routes counts once.
function reachableFrom(
  frontier: readonly SkillId[],
  seen: ReadonlySet<SkillId>,
  dependentsOf: ReadonlyMap<SkillId, readonly SkillId[]>,
): ReadonlySet<SkillId> {
  const next = [
    ...new Set(
      frontier
        .flatMap((skillId) => dependentsOf.get(skillId) ?? [])
        .filter((skillId) => !seen.has(skillId)),
    ),
  ];
  return next.length === 0 ? seen : reachableFrom(next, new Set([...seen, ...next]), dependentsOf);
}

function placeRemaining(
  remaining: readonly GapStep[],
  placed: readonly GapStep[],
  context: OrderContext,
): readonly GapStep[] {
  if (remaining.length === 0) return placed;
  const placedIds = new Set(placed.map(({ skillId }) => skillId));
  const [next] = remaining
    .filter((step) => isReady(step, placedIds, context))
    .toSorted((first, second) => compareReadySteps(first, second, placedIds, context));
  // The overlay has no cycle (checked at start-up), so one step is always ready. Only steps
  // built by hand can end here.
  if (next === undefined) throw new CyclicStepsError(remaining.map(({ skillId }) => skillId));
  return placeRemaining(
    remaining.filter((step) => step !== next),
    [...placed, next],
    context,
  );
}

function isReady(step: GapStep, placedIds: ReadonlySet<SkillId>, context: OrderContext): boolean {
  return (context.prerequisiteIdsOf.get(step.skillId) ?? []).every((skillId) =>
    placedIds.has(skillId),
  );
}

// A preference only: the caller takes such a step when nothing else is ready, so it can never
// deadlock the order or add a step. A parent outside the gap, such as an excluded one, does
// not count.
function hasUnplacedParent(
  step: GapStep,
  placedIds: ReadonlySet<SkillId>,
  context: OrderContext,
): boolean {
  const parent = context.graph.getParent(step.skillId);
  return parent !== null && context.gapSkillIds.has(parent.id) && !placedIds.has(parent.id);
}

// The key of docs/domain.md section 8: the first difference decides.
function compareReadySteps(
  first: GapStep,
  second: GapStep,
  placedIds: ReadonlySet<SkillId>,
  context: OrderContext,
): number {
  const unlocks = (step: GapStep): number => context.unlockCountOf.get(step.skillId) ?? 0;
  const difference = [
    Number(hasUnplacedParent(first, placedIds, context)) -
      Number(hasUnplacedParent(second, placedIds, context)),
    unlocks(second) - unlocks(first),
    first.hours - second.hours,
    first.skillId - second.skillId,
  ].find((value) => value !== 0);
  return difference ?? 0;
}
