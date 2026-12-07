import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { InvalidGoalTemplatesError } from '../src/domain/errors.ts';
import { buildSkillGraph } from '../src/domain/skill-graph.ts';
import { DEFAULT_GOAL_TEMPLATES_PATH, loadGoalTemplates } from '../src/load-goal-templates.ts';

const REPO_ROOT = fileURLToPath(new URL('../', import.meta.url));
const SKILL_GRAPH = buildSkillGraph(
  [
    { id: 92, name: 'SQL', parent_id: null },
    { id: 14, name: 'PostgreSQL', parent_id: 92 },
  ],
  { version: 1, prerequisites: [] },
);
const TEMPLATE = {
  id: 'data-analyst',
  name: 'Data analyst',
  type: 'role',
  keywords: ['sql'],
  targets: [{ skillId: 92, level: 3 }],
};

// Runs the call once and hands back what it threw, so the class and the issues are asserted
// on one error instead of calling the loader again for each assertion.
function errorThrownBy(run: () => unknown): unknown {
  try {
    run();
  } catch (error: unknown) {
    return error;
  }
  throw new Error('expected the call to throw');
}

describe('loadGoalTemplates', () => {
  let directory: string;
  let templatesPath: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'carryspan-templates-'));
    templatesPath = join(directory, 'goal-templates.json');
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it('points the default path at the data directory of the repository', () => {
    expect(DEFAULT_GOAL_TEMPLATES_PATH).toBe(join(REPO_ROOT, 'data', 'goal-templates.json'));
  });

  it('loads a valid file, checking its skills against the graph', () => {
    writeFileSync(templatesPath, JSON.stringify({ version: 1, templates: [TEMPLATE] }));

    const templates = loadGoalTemplates(SKILL_GRAPH, templatesPath);

    expect(templates).toEqual([TEMPLATE]);
  });

  it('fails with InvalidGoalTemplatesError, naming the path, when the file is missing', () => {
    const error = errorThrownBy(() => loadGoalTemplates(SKILL_GRAPH, templatesPath));

    expect(error).toBeInstanceOf(InvalidGoalTemplatesError);
    expect(error).toHaveProperty('issues', [
      expect.stringContaining(`cannot read ${templatesPath}`),
    ]);
  });

  it('fails with InvalidGoalTemplatesError, naming the path, when the file is not JSON', () => {
    writeFileSync(templatesPath, '{ not json');

    const error = errorThrownBy(() => loadGoalTemplates(SKILL_GRAPH, templatesPath));

    expect(error).toBeInstanceOf(InvalidGoalTemplatesError);
    expect(error).toHaveProperty('issues', [
      expect.stringContaining(`${templatesPath} is not valid JSON`),
    ]);
  });

  it('fails when a target names a skill that is not in the graph', () => {
    const unknown = { ...TEMPLATE, targets: [{ skillId: 999, level: 1 }] };
    writeFileSync(templatesPath, JSON.stringify({ version: 1, templates: [unknown] }));

    const error = errorThrownBy(() => loadGoalTemplates(SKILL_GRAPH, templatesPath));

    expect(error).toBeInstanceOf(InvalidGoalTemplatesError);
    expect(error).toHaveProperty('issues', [expect.stringContaining('names skill 999')]);
  });
});
