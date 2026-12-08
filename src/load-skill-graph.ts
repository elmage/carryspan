import { fileURLToPath } from 'node:url';

import { InvalidOverlayError, InvalidSkillGraphError } from './domain/errors.ts';
import { type SkillGraph, buildSkillGraph } from './domain/skill-graph.ts';
import { readJsonFile } from './read-json-file.ts';

export interface SkillGraphPaths {
  readonly skillsPath: string;
  readonly overlayPath: string;
}

export const DEFAULT_SKILL_GRAPH_PATHS: SkillGraphPaths = {
  skillsPath: fileURLToPath(new URL('../data/skills.json', import.meta.url)),
  overlayPath: fileURLToPath(new URL('../data/skill-overlay.json', import.meta.url)),
};

// Each failure throws the error class of its own file, so a start-up failure says which file
// to fix.
export function loadSkillGraph(paths: SkillGraphPaths = DEFAULT_SKILL_GRAPH_PATHS): SkillGraph {
  const skillsInput = readJsonFile(
    paths.skillsPath,
    (issues, options) => new InvalidSkillGraphError(issues, options),
  );
  const overlayInput = readJsonFile(
    paths.overlayPath,
    (issues, options) => new InvalidOverlayError(issues, options),
  );
  return buildSkillGraph(skillsInput, overlayInput);
}
