import { describe, expect, it, vi } from 'vitest';

import { findCycle } from '../../src/domain/find-cycle.ts';
import type { SkillId } from '../../src/domain/skill.ts';

type Edge = readonly [from: SkillId, to: SkillId];

// Far deeper than a recursive search could go, so these tests fail if the search ever
// stops being iterative.
const LONG_CHAIN_LENGTH = 100_000;

// A rung is a diamond: its top node, the two nodes beside each other below it, and the top
// of the next rung, which the next rung counts as its own.
const NODES_PER_RUNG = 3;

// The paths from the first node double with each rung, so 4,096 of them for 12 rungs if
// finished nodes are not remembered. Few enough that a broken search fails on the lookup
// count at once instead of hanging, which a taller ladder would.
const DIAMOND_RUNGS = 12;

function successorsOf(edges: readonly Edge[]): ReadonlyMap<SkillId, readonly SkillId[]> {
  const grouped = Map.groupBy(edges, ([from]) => from);
  return new Map([...grouped].map(([from, group]) => [from, group.map(([, to]) => to)]));
}

function diamondLadder(rungs: number): readonly Edge[] {
  return Array.from({ length: rungs }, (_, rung): readonly Edge[] => {
    const top = NODES_PER_RUNG * rung + 1;
    const next = NODES_PER_RUNG * (rung + 1) + 1;
    return [
      [top, top + 1],
      [top, top + 2],
      [top + 1, next],
      [top + 2, next],
    ];
  }).flat();
}

describe('findCycle', () => {
  it('returns undefined for an empty graph', () => {
    // Arrange
    const successors = successorsOf([]);

    // Act
    const cycle = findCycle(successors);

    // Assert
    expect(cycle).toBeUndefined();
  });

  it('returns undefined for a chain', () => {
    const successors = successorsOf([
      [1, 2],
      [2, 3],
    ]);

    const cycle = findCycle(successors);

    expect(cycle).toBeUndefined();
  });

  it('does not treat a diamond as a cycle', () => {
    const successors = successorsOf([
      [1, 2],
      [1, 3],
      [2, 4],
      [3, 4],
    ]);

    const cycle = findCycle(successors);

    expect(cycle).toBeUndefined();
  });

  it('handles a node that only appears as a successor', () => {
    const successors = successorsOf([[1, 2]]);

    const cycle = findCycle(successors);

    expect(cycle).toBeUndefined();
  });

  it('finds a node that points at itself', () => {
    const successors = successorsOf([[5, 5]]);

    const cycle = findCycle(successors);

    expect(cycle).toEqual([5, 5]);
  });

  it('names a two-node cycle', () => {
    const successors = successorsOf([
      [1, 2],
      [2, 1],
    ]);

    const cycle = findCycle(successors);

    expect(cycle).toEqual([1, 2, 1]);
  });

  it('names a three-node cycle', () => {
    const successors = successorsOf([
      [1, 2],
      [2, 3],
      [3, 1],
    ]);

    const cycle = findCycle(successors);

    expect(cycle).toEqual([1, 2, 3, 1]);
  });

  it('starts the path at the smallest id whichever node the search enters at', () => {
    // 30 is visited first, so the raw path would read 30, 10, 20, 30.
    const successors = successorsOf([
      [30, 10],
      [10, 20],
      [20, 30],
    ]);

    const cycle = findCycle(successors);

    expect(cycle).toEqual([10, 20, 30, 10]);
  });

  it('leaves out the tail that leads into the cycle', () => {
    const successors = successorsOf([
      [9, 1],
      [1, 2],
      [2, 3],
      [3, 1],
    ]);

    const cycle = findCycle(successors);

    expect(cycle).toEqual([1, 2, 3, 1]);
  });

  it('finds a cycle in a component the search reaches after an acyclic one', () => {
    const successors = successorsOf([
      [1, 2],
      [2, 3],
      [10, 11],
      [11, 10],
    ]);

    const cycle = findCycle(successors);

    expect(cycle).toEqual([10, 11, 10]);
  });

  it('does not stack-overflow on a long chain', () => {
    const chain = Array.from({ length: LONG_CHAIN_LENGTH - 1 }, (_, index): Edge => [
      index + 1,
      index + 2,
    ]);
    const successors = successorsOf(chain);

    const cycle = findCycle(successors);

    expect(cycle).toBeUndefined();
  });

  it('finds the cycle that closes a long chain', () => {
    const closedChain = Array.from({ length: LONG_CHAIN_LENGTH }, (_, index): Edge => [
      index + 1,
      ((index + 1) % LONG_CHAIN_LENGTH) + 1,
    ]);
    const successors = successorsOf(closedChain);

    const cycle = findCycle(successors);

    expect(cycle).toHaveLength(LONG_CHAIN_LENGTH + 1);
    expect(cycle?.[0]).toBe(1);
    expect(cycle?.at(-1)).toBe(1);
  });

  it('names the first cycle in the order of the map when there are several', () => {
    // The cycle between 10 and 11 is listed first, so it is found before the one at 1 and 2.
    const successors = successorsOf([
      [10, 11],
      [11, 10],
      [1, 2],
      [2, 1],
    ]);

    const cycle = findCycle(successors);

    expect(cycle).toEqual([10, 11, 10]);
  });

  it('expands every node once, however many paths lead to it', () => {
    const successors = successorsOf(diamondLadder(DIAMOND_RUNGS));
    const lookups = vi.spyOn(successors, 'get');

    const cycle = findCycle(successors);

    expect(cycle).toBeUndefined();
    // One lookup per node: the rungs' nodes plus the bottom node that has no successors.
    expect(lookups).toHaveBeenCalledTimes(NODES_PER_RUNG * DIAMOND_RUNGS + 1);
  });
});
