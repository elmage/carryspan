import { describe, expect, expectTypeOf, it } from 'vitest';

import {
  InvalidOverlayError,
  InvalidSkillGraphError,
  UnknownSkillError,
} from '../../src/domain/errors.ts';
import { type SkillGraph, buildSkillGraph } from '../../src/domain/skill-graph.ts';
import type { Prerequisite, Skill } from '../../src/domain/skill.ts';

const UNKNOWN_ID = 999;

// PostgreSQL is listed before MySQL on purpose: lookups must not depend on file order.
const SKILLS = [
  { id: 92, name: 'SQL', parent_id: null },
  { id: 14, name: 'PostgreSQL', parent_id: 92 },
  { id: 5, name: 'MySQL', parent_id: 92 },
  { id: 13, name: 'Docker', parent_id: null },
  { id: 177, name: 'DevOps', parent_id: null },
  { id: 88, name: 'Kubernetes', parent_id: 177 },
];

const OVERLAY = {
  version: 1,
  prerequisites: [{ skillId: 88, requires: [{ skillId: 13, minimumLevel: 2 }] }],
};

function exampleGraph(): SkillGraph {
  return buildSkillGraph(SKILLS, OVERLAY);
}

describe('buildSkillGraph', () => {
  it('lists every skill ascending by id', () => {
    // Arrange
    const graph = exampleGraph();

    // Act
    const ids = graph.skills.map(({ id }) => id);

    // Assert
    expect(ids).toEqual([5, 13, 14, 88, 92, 177]);
  });

  it('looks a skill up by id', () => {
    expect(exampleGraph().getSkill(14)).toEqual({ id: 14, name: 'PostgreSQL', parentId: 92 });
  });

  it('says whether a skill exists', () => {
    const graph = exampleGraph();

    expect(graph.hasSkill(14)).toBe(true);
    expect(graph.hasSkill(UNKNOWN_ID)).toBe(false);
  });

  it('returns the parent skill, and null for a root', () => {
    const graph = exampleGraph();

    expect(graph.getParent(14)).toEqual({ id: 92, name: 'SQL', parentId: null });
    expect(graph.getParent(92)).toBeNull();
  });

  it('returns the children ascending by id, and none for a leaf', () => {
    const graph = exampleGraph();

    expect(graph.getChildren(92).map(({ id }) => id)).toEqual([5, 14]);
    expect(graph.getChildren(14)).toEqual([]);
  });

  it('returns the prerequisites from the overlay, and none for a skill without an entry', () => {
    const graph = exampleGraph();

    expect(graph.getPrerequisites(88)).toEqual([{ skillId: 13, minimumLevel: 2 }]);
    expect(graph.getPrerequisites(14)).toEqual([]);
  });

  it('keeps the category parent and the prerequisite apart', () => {
    // Kubernetes sits under DevOps but needs Docker: the parent is no prerequisite.
    const graph = exampleGraph();

    expect(graph.getParent(88)?.id).toBe(177);
    expect(graph.getPrerequisites(88).map(({ skillId }) => skillId)).toEqual([13]);
  });

  it('declares every list it hands out read-only', () => {
    // No runtime effect: pnpm typecheck fails if a result stops being readonly, because
    // the lists are the graph's own and a caller that pushed to one would change the graph.
    expectTypeOf<SkillGraph['skills']>().toEqualTypeOf<readonly Skill[]>();
    expectTypeOf<ReturnType<SkillGraph['getChildren']>>().toEqualTypeOf<readonly Skill[]>();
    expectTypeOf<ReturnType<SkillGraph['getPrerequisites']>>().toEqualTypeOf<
      readonly Prerequisite[]
    >();
  });

  it('does not change what the caller passed in', () => {
    const skillsBefore = structuredClone(SKILLS);
    const overlayBefore = structuredClone(OVERLAY);

    buildSkillGraph(SKILLS, OVERLAY);

    expect(SKILLS).toEqual(skillsBefore);
    expect(OVERLAY).toEqual(overlayBefore);
  });

  it.each([
    ['getSkill', (graph: SkillGraph) => graph.getSkill(UNKNOWN_ID)],
    ['getParent', (graph: SkillGraph) => graph.getParent(UNKNOWN_ID)],
    ['getChildren', (graph: SkillGraph) => graph.getChildren(UNKNOWN_ID)],
    ['getPrerequisites', (graph: SkillGraph) => graph.getPrerequisites(UNKNOWN_ID)],
  ])('%s throws UnknownSkillError for an id that is not in the graph', (_name, lookup) => {
    const run = (): unknown => lookup(exampleGraph());

    expect(run).toThrow(UnknownSkillError);
    expect(run).toThrow('Unknown skill id: 999');
    expect(run).toThrow(
      expect.objectContaining({ name: 'UnknownSkillError', skillId: UNKNOWN_ID }),
    );
  });

  it('throws InvalidSkillGraphError for a broken skills file', () => {
    expect(() => buildSkillGraph([], OVERLAY)).toThrow(InvalidSkillGraphError);
  });

  it('throws InvalidOverlayError for a broken overlay', () => {
    expect(() => buildSkillGraph(SKILLS, { version: 2, prerequisites: [] })).toThrow(
      InvalidOverlayError,
    );
  });

  it('rejects an overlay entry for a skill that is not in the skills file', () => {
    const overlay = {
      version: 1,
      prerequisites: [{ skillId: UNKNOWN_ID, requires: [{ skillId: 13, minimumLevel: 1 }] }],
    };

    expect(() => buildSkillGraph(SKILLS, overlay)).toThrow(InvalidOverlayError);
  });

  it('reports the skills file first when both inputs are broken', () => {
    expect(() => buildSkillGraph([], { version: 2 })).toThrow(InvalidSkillGraphError);
  });
});
