import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { InvalidOverlayError, InvalidSkillGraphError } from './domain/errors.ts';
import { type SkillGraph, buildSkillGraph } from './domain/skill-graph.ts';

export interface SkillGraphPaths {
  readonly skillsPath: string;
  readonly overlayPath: string;
}

export const DEFAULT_SKILL_GRAPH_PATHS: SkillGraphPaths = {
  skillsPath: fileURLToPath(new URL('../data/skills.json', import.meta.url)),
  overlayPath: fileURLToPath(new URL('../data/skill-overlay.json', import.meta.url)),
};

type IssuesErrorFactory = (issues: readonly string[]) => Error;

// The file reading lives here and not in src/domain, which may not touch the file system.
// It is synchronous on purpose: it runs once, before the server listens, and a bad file must
// stop start-up. Each failure throws the error class of its own file, and a read or parse
// failure also names the path, so a start-up failure says which file to fix.
export function loadSkillGraph(paths: SkillGraphPaths = DEFAULT_SKILL_GRAPH_PATHS): SkillGraph {
  const skillsInput = readJsonFile(
    paths.skillsPath,
    (issues) => new InvalidSkillGraphError(issues),
  );
  const overlayInput = readJsonFile(paths.overlayPath, (issues) => new InvalidOverlayError(issues));
  return buildSkillGraph(skillsInput, overlayInput);
}

function readJsonFile(path: string, createError: IssuesErrorFactory): unknown {
  return parseJson(path, readText(path, createError), createError);
}

function readText(path: string, createError: IssuesErrorFactory): string {
  try {
    return readFileSync(path, 'utf8');
  } catch (error: unknown) {
    throw createError([`cannot read ${path}: ${describeError(error)}`]);
  }
}

function parseJson(path: string, text: string, createError: IssuesErrorFactory): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch (error: unknown) {
    throw createError([`${path} is not valid JSON: ${describeError(error)}`]);
  }
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
