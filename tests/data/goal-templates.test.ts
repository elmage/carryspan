import { describe, expect, it } from 'vitest';

import type { GoalTemplate } from '../../src/domain/goal-templates-file.ts';
import { loadGoalTemplates } from '../../src/load-goal-templates.ts';
import { loadSkillGraph } from '../../src/load-skill-graph.ts';

type Targets = readonly (readonly [skillId: number, level: 1 | 2 | 3 | 4])[];

interface ChosenTemplate {
  readonly id: string;
  readonly name: string;
  readonly type: GoalTemplate['type'];
  readonly keywords: readonly string[];
  readonly targets: Targets;
}

// The templates of docs/domain.md section 6, ascending by id. The goal-mapping fallback and the
// worked examples rest on these targets, so a change to data/goal-templates.json must change
// this list with it. The ids are the kit.
const CHOSEN_TEMPLATES: readonly ChosenTemplate[] = [
  {
    id: 'ai-engineer-rag',
    name: 'AI engineer building RAG apps',
    type: 'role',
    keywords: ['ai', 'rag', 'llm', 'genai', 'generative ai', 'openai', 'langchain', 'prompt'],
    targets: [
      [1336, 1], // AI
      [1574, 2], // AI Engineering
      [559, 3], // Prompt Engineering
      [1319, 3], // RAG
      [558, 2], // OpenAI API
      [1628, 2], // Claude Code
      [75, 3], // Python
      [612, 2], // LangChain
      [14, 2], // PostgreSQL
      [13, 2], // Docker
      [377, 3], // REST API
    ],
  },
  {
    id: 'backend-python',
    name: 'Backend Python developer',
    type: 'role',
    keywords: ['python', 'backend', 'back end', 'fastapi', 'django', 'flask', 'api'],
    targets: [
      [75, 3], // Python
      [430, 3], // FastAPI
      [377, 3], // REST API
      [14, 3], // PostgreSQL
      [19, 2], // Redis
      [13, 2], // Docker
      [233, 2], // Git
    ],
  },
  {
    id: 'data-analyst',
    name: 'Data analyst',
    type: 'role',
    keywords: ['data', 'analyst', 'analytics', 'sql', 'pandas', 'tableau', 'dashboards', 'bi'],
    targets: [
      [92, 3], // SQL
      [75, 3], // Python
      [173, 3], // Pandas
      [167, 2], // NumPy
      [315, 3], // Data Analytics
      [454, 2], // Tableau
      [233, 2], // Git
    ],
  },
  {
    id: 'devops-cloud',
    name: 'DevOps and cloud engineer',
    type: 'role',
    keywords: [
      'devops',
      'cloud',
      'kubernetes',
      'docker',
      'terraform',
      'aws',
      'sre',
      'infrastructure',
      'ci/cd',
      'platform',
    ],
    targets: [
      [204, 3], // Linux
      [97, 2], // Bash
      [233, 2], // Git
      [13, 3], // Docker
      [88, 3], // Kubernetes
      [152, 2], // Terraform
      [17, 3], // AWS
      [1183, 3], // GitHub Actions
      [134, 2], // Grafana
    ],
  },
  {
    id: 'fullstack-typescript',
    name: 'Full-stack TypeScript developer',
    type: 'stack',
    keywords: [
      'typescript',
      'javascript',
      'full stack',
      'fullstack',
      'react',
      'next.js',
      'node.js',
      'node',
      'frontend',
    ],
    targets: [
      [7, 3], // JavaScript
      [26, 3], // TypeScript
      [33, 3], // Node.js
      [9, 3], // React.js
      [113, 2], // Next.js
      [377, 3], // REST API
      [14, 2], // PostgreSQL
      [233, 2], // Git
    ],
  },
];

describe('data/goal-templates.json', () => {
  // Loaded inside each test, so a broken data file fails a test with its message instead of
  // failing the whole file at collection.
  const loadTemplates = (): readonly GoalTemplate[] => loadGoalTemplates(loadSkillGraph());

  it('holds the five templates of docs/domain.md section 6, ascending by id', () => {
    expect(loadTemplates().map(({ id }) => id)).toEqual(CHOSEN_TEMPLATES.map(({ id }) => id));
  });

  it.each(CHOSEN_TEMPLATES)('keeps the $id template as chosen', (chosen) => {
    expect(loadTemplates().find(({ id }) => id === chosen.id)).toEqual({
      id: chosen.id,
      name: chosen.name,
      type: chosen.type,
      keywords: chosen.keywords,
      targets: chosen.targets.map(([skillId, level]) => ({ skillId, level })),
    });
  });
});
