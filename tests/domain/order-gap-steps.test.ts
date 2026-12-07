import { describe, expect, it } from 'vitest';

import { CyclicStepsError } from '../../src/domain/errors.ts';
import type { GapStep } from '../../src/domain/gap-analysis.ts';
import { orderGapSteps } from '../../src/domain/order-gap-steps.ts';
import { type SkillGraph, buildSkillGraph } from '../../src/domain/skill-graph.ts';

// Every skill id used below is a root unless a test gives it a parent. The overlay is empty:
// the order reads its edges from requiredBy, which is how gap analysis hands them over.
function graphOf(...parents: readonly (readonly [id: number, parentId: number | null])[]) {
  return buildSkillGraph(
    parents.map(([id, parentId]) => ({ id, name: `Skill ${String(id)}`, parent_id: parentId })),
    { version: 1, prerequisites: [] },
  );
}

function roots(...ids: readonly number[]): SkillGraph {
  return graphOf(...ids.map((id) => [id, null] as const));
}

// A step with the same hours unless a test says otherwise, so only the rule under test decides.
function step(skillId: number, overrides: Partial<GapStep> = {}): GapStep {
  return {
    skillId,
    fromLevel: 0,
    toLevel: 1,
    hours: 10,
    origin: 'goal',
    requiredBy: [],
    ...overrides,
  };
}

function orderOf(steps: readonly GapStep[], graph: SkillGraph): number[] {
  return orderGapSteps(steps, graph).map(({ skillId }) => skillId);
}

describe('orderGapSteps', () => {
  it('puts a prerequisite before the skill that requires it, whatever their hours and ids', () => {
    // Arrange
    const steps = [step(2, { hours: 1 }), step(1, { hours: 100, requiredBy: [2] })];

    // Act
    const order = orderOf(steps, roots(1, 2));

    // Assert
    expect(order).toEqual([1, 2]);
  });

  it('takes the step that unlocks more steps first', () => {
    const steps = [
      step(10, { hours: 5 }),
      step(20, { hours: 50, requiredBy: [21, 22] }),
      step(21, { hours: 30 }),
      step(22, { hours: 30 }),
    ];

    expect(orderOf(steps, roots(10, 20, 21, 22))).toEqual([20, 10, 21, 22]);
  });

  it('counts the steps that depend on it through other steps as unlocked', () => {
    // 30 unlocks 31 and 32 (through 31); 20 unlocks only 21. Same hours, and 20 has the lower id.
    const steps = [
      step(20, { requiredBy: [21] }),
      step(21),
      step(30, { requiredBy: [31] }),
      step(31, { requiredBy: [32] }),
      step(32),
    ];

    expect(orderOf(steps, roots(20, 21, 30, 31, 32))).toEqual([30, 20, 31, 21, 32]);
  });

  it('counts a step reached by two routes once', () => {
    // 40 reaches 41, 42 and 43 (twice: through 41 and through 42): 3 steps, not 4. 50 reaches
    // 51, 52 and 53: also 3, and it needs fewer hours, so it goes first. Counting 43 twice
    // would put 40 first.
    const steps = [
      step(40, { requiredBy: [41, 42] }),
      step(41, { requiredBy: [43] }),
      step(42, { requiredBy: [43] }),
      step(43),
      step(50, { hours: 5, requiredBy: [51] }),
      step(51, { requiredBy: [52] }),
      step(52, { requiredBy: [53] }),
      step(53),
    ];

    expect(orderOf(steps, roots(40, 41, 42, 43, 50, 51, 52, 53))).toEqual([
      50, 40, 51, 41, 42, 52, 43, 53,
    ]);
  });

  it('takes the step with fewer hours when the unlocks tie', () => {
    const steps = [step(60, { hours: 30 }), step(61, { hours: 20 })];

    expect(orderOf(steps, roots(60, 61))).toEqual([61, 60]);
  });

  it('takes the lower skill id when unlocks and hours tie', () => {
    const steps = [step(71), step(70)];

    expect(orderOf(steps, roots(70, 71))).toEqual([70, 71]);
  });

  it('puts a step whose parent is in the gap and not yet placed behind the other ready steps', () => {
    // 81 is a child of 80 and unlocks two steps, so without the preference it would go first.
    const graph = graphOf([80, null], [81, 80], [82, null], [83, null], [84, null]);
    const steps = [
      step(80, { hours: 50 }),
      step(81, { requiredBy: [83, 84] }),
      step(82),
      step(83),
      step(84),
    ];

    expect(orderOf(steps, graph)).toEqual([82, 80, 81, 83, 84]);
  });

  it('still takes a step whose parent is unplaced when it is the only one ready', () => {
    // 90 requires 91, and 91 is a child of 90: the preference must not deadlock the order.
    const graph = graphOf([90, null], [91, 90]);
    const steps = [step(90), step(91, { requiredBy: [90] })];

    expect(orderOf(steps, graph)).toEqual([91, 90]);
  });

  it('does not hold back a step whose parent is not in the gap', () => {
    // 100 is the parent of 101 but has no step, so 101 keeps its unlock lead over 103.
    const graph = graphOf([100, null], [101, 100], [102, null], [103, null]);
    const steps = [step(101, { hours: 50, requiredBy: [102] }), step(102), step(103, { hours: 5 })];

    expect(orderOf(steps, graph)).toEqual([101, 103, 102]);
  });

  it('gives the same order for the steps in any input order', () => {
    const steps = [
      step(40, { requiredBy: [41, 42] }),
      step(41, { requiredBy: [43] }),
      step(42, { requiredBy: [43] }),
      step(43),
    ];
    const graph = roots(40, 41, 42, 43);

    expect(orderOf(steps, graph)).toEqual([40, 41, 42, 43]);
    expect(orderOf(steps.toReversed(), graph)).toEqual([40, 41, 42, 43]);
  });

  it('answers an empty order for no steps', () => {
    expect(orderGapSteps([], roots(1))).toEqual([]);
  });

  it('leaves the steps it is given as they were', () => {
    const steps = [step(2), step(1, { requiredBy: [2] })];
    const before = structuredClone(steps);

    orderGapSteps(steps, roots(1, 2));

    expect(steps).toEqual(before);
  });

  it('throws when the steps require each other in a circle', () => {
    // Overlay cycles are rejected at start-up, so only a broken caller can get here.
    const steps = [step(110, { requiredBy: [111] }), step(111, { requiredBy: [110] })];

    const run = (): unknown => orderGapSteps(steps, roots(110, 111));

    expect(run).toThrow(CyclicStepsError);
    expect(run).toThrow(expect.objectContaining({ skillIds: [110, 111] }));
  });
});
