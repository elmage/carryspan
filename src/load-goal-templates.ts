import { fileURLToPath } from 'node:url';

import { InvalidGoalTemplatesError } from './domain/errors.ts';
import { type GoalTemplate, parseGoalTemplatesFile } from './domain/goal-templates-file.ts';
import type { SkillGraph } from './domain/skill-graph.ts';
import { readJsonFile } from './read-json-file.ts';

export const DEFAULT_GOAL_TEMPLATES_PATH = fileURLToPath(
  new URL('../data/goal-templates.json', import.meta.url),
);

// Runs at start-up, after the skill graph: the targets are checked against its skills, and a
// bad file stops the service before it listens.
export function loadGoalTemplates(
  skillGraph: SkillGraph,
  path: string = DEFAULT_GOAL_TEMPLATES_PATH,
): readonly GoalTemplate[] {
  const input = readJsonFile(
    path,
    (issues, options) => new InvalidGoalTemplatesError(issues, options),
  );
  return parseGoalTemplatesFile(input, new Set(skillGraph.skills.map(({ id }) => id)));
}
