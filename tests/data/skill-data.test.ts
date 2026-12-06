import { describe, expect, it } from 'vitest';

import type { Prerequisite, SkillId } from '../../src/domain/skill.ts';
import { loadSkillGraph } from '../../src/load-skill-graph.ts';

// The overlay was picked by hand from candidate edges (decision D10), so a change to
// data/skill-overlay.json must change this list with it. The ids are the kit's.
const CHOSEN_PREREQUISITES: readonly (readonly [SkillId, readonly Prerequisite[]])[] = [
  [24, [{ skillId: 21, minimumLevel: 1 }]], // Bootstrap needs HTML
  [41, [{ skillId: 9, minimumLevel: 2 }]], // React Native needs React.js
  [74, [{ skillId: 377, minimumLevel: 1 }]], // Postman needs REST API
  [88, [{ skillId: 13, minimumLevel: 2 }]], // Kubernetes needs Docker
  [113, [{ skillId: 9, minimumLevel: 2 }]], // Next.js needs React.js
  [129, [{ skillId: 21, minimumLevel: 1 }]], // Tailwind needs HTML
  [163, [{ skillId: 26, minimumLevel: 2 }]], // Nest.js needs TypeScript
  [179, [{ skillId: 92, minimumLevel: 2 }]], // Data Engineering needs SQL
  [315, [{ skillId: 92, minimumLevel: 2 }]], // Data Analytics needs SQL
  [385, [{ skillId: 75, minimumLevel: 2 }]], // Machine Learning needs Python
  [559, [{ skillId: 1336, minimumLevel: 1 }]], // Prompt Engineering needs AI
  [612, [{ skillId: 558, minimumLevel: 1 }]], // LangChain needs OpenAI API
  [1183, [{ skillId: 233, minimumLevel: 1 }]], // GitHub Actions needs Git
  [1285, [{ skillId: 233, minimumLevel: 1 }]], // GitLab needs Git
  [
    1319, // RAG needs OpenAI API and Prompt Engineering
    [
      { skillId: 558, minimumLevel: 2 },
      { skillId: 559, minimumLevel: 2 },
    ],
  ],
  [1574, [{ skillId: 75, minimumLevel: 2 }]], // AI Engineering needs Python
];

// The kit's file is read-only input. A different count means the file was truncated or
// replaced, which the overlay ids above would not survive anyway.
const KIT_SKILL_COUNT = 100;

describe('the real data files', () => {
  const graph = loadSkillGraph();

  it('builds the category tree from the kit file', () => {
    expect(graph.skills).toHaveLength(KIT_SKILL_COUNT);
    // Docs example 1 relies on PostgreSQL sitting under SQL.
    expect(graph.getParent(14)?.name).toBe('SQL');
    expect(graph.getChildren(92).map(({ id }) => id)).toContain(14);
  });

  it('gives exactly the chosen skills their prerequisites', () => {
    const withPrerequisites = graph.skills
      .map(({ id }) => [id, graph.getPrerequisites(id)] as const)
      .filter(([, prerequisites]) => prerequisites.length > 0);

    expect(withPrerequisites).toEqual(CHOSEN_PREREQUISITES);
  });

  it('keeps the category parent apart from the prerequisite', () => {
    // Next.js sits under Node.js (33) but needs React.js (9).
    expect(graph.getParent(113)?.id).toBe(33);
    expect(graph.getPrerequisites(113)).toEqual([{ skillId: 9, minimumLevel: 2 }]);
  });

  it('never lists the category parent of a skill as its prerequisite', () => {
    // docs/domain.md section 2: a parent is a soft hint, so an edge that repeats the parent
    // link would make a hint into a block.
    const skillsRequiringTheirParent = graph.skills
      .filter(({ id, parentId }) =>
        graph.getPrerequisites(id).some((prerequisite) => prerequisite.skillId === parentId),
      )
      .map(({ id }) => id);

    expect(skillsRequiringTheirParent).toEqual([]);
  });
});
