import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { InvalidOverlayError, InvalidSkillGraphError } from '../src/domain/errors.ts';
import { DEFAULT_SKILL_GRAPH_PATHS, loadSkillGraph } from '../src/load-skill-graph.ts';

const REPO_ROOT = fileURLToPath(new URL('../', import.meta.url));
const SKILLS = [
  { id: 92, name: 'SQL', parent_id: null },
  { id: 14, name: 'PostgreSQL', parent_id: 92 },
  { id: 13, name: 'Docker', parent_id: null },
  { id: 88, name: 'Kubernetes', parent_id: null },
];
const OVERLAY = {
  version: 1,
  prerequisites: [{ skillId: 88, requires: [{ skillId: 13, minimumLevel: 2 }] }],
};
const EMPTY_OVERLAY = { version: 1, prerequisites: [] };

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

describe('loadSkillGraph', () => {
  let directory: string;
  let skillsPath: string;
  let overlayPath: string;

  const writeJson = (path: string, value: unknown): void => {
    writeFileSync(path, JSON.stringify(value));
  };

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'carryspan-graph-'));
    skillsPath = join(directory, 'skills.json');
    overlayPath = join(directory, 'overlay.json');
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it('points the default paths at the data directory of the repository', () => {
    expect(DEFAULT_SKILL_GRAPH_PATHS).toEqual({
      skillsPath: join(REPO_ROOT, 'data', 'skills.json'),
      overlayPath: join(REPO_ROOT, 'data', 'skill-overlay.json'),
    });
  });

  it('loads a valid pair of files into one graph', () => {
    // Arrange
    writeJson(skillsPath, SKILLS);
    writeJson(overlayPath, OVERLAY);

    // Act
    const graph = loadSkillGraph({ skillsPath, overlayPath });

    // Assert
    expect(graph.getSkill(14)).toEqual({ id: 14, name: 'PostgreSQL', parentId: 92 });
    expect(graph.getPrerequisites(88)).toEqual([{ skillId: 13, minimumLevel: 2 }]);
  });

  it('names the skills file when it cannot be read', () => {
    writeJson(overlayPath, EMPTY_OVERLAY);

    const error = errorThrownBy(() => loadSkillGraph({ skillsPath, overlayPath }));

    expect(error).toBeInstanceOf(InvalidSkillGraphError);
    expect(error).toMatchObject({
      issues: [expect.stringContaining(`cannot read ${skillsPath}`)],
    });
  });

  it('names the overlay file when it cannot be read', () => {
    writeJson(skillsPath, SKILLS);

    const error = errorThrownBy(() => loadSkillGraph({ skillsPath, overlayPath }));

    expect(error).toBeInstanceOf(InvalidOverlayError);
    expect(error).toMatchObject({
      issues: [expect.stringContaining(`cannot read ${overlayPath}`)],
    });
  });

  it('names the skills file when it is not valid JSON', () => {
    writeFileSync(skillsPath, '[{ "id": 1,');
    writeJson(overlayPath, EMPTY_OVERLAY);

    const error = errorThrownBy(() => loadSkillGraph({ skillsPath, overlayPath }));

    expect(error).toBeInstanceOf(InvalidSkillGraphError);
    expect(error).toMatchObject({
      issues: [expect.stringContaining(`${skillsPath} is not valid JSON`)],
    });
  });

  it('names the overlay file when it is not valid JSON', () => {
    writeJson(skillsPath, SKILLS);
    writeFileSync(overlayPath, '{ "version": ');

    const error = errorThrownBy(() => loadSkillGraph({ skillsPath, overlayPath }));

    expect(error).toBeInstanceOf(InvalidOverlayError);
    expect(error).toMatchObject({
      issues: [expect.stringContaining(`${overlayPath} is not valid JSON`)],
    });
  });

  it('lets the validation errors of the graph through unchanged', () => {
    writeJson(skillsPath, [...SKILLS, { id: 13, name: 'Docker again', parent_id: null }]);
    writeJson(overlayPath, EMPTY_OVERLAY);

    const error = errorThrownBy(() => loadSkillGraph({ skillsPath, overlayPath }));

    expect(error).toBeInstanceOf(InvalidSkillGraphError);
    expect(error).toMatchObject({ issues: ['duplicate skill id 13 (Docker, Docker again)'] });
  });
});
