import { describe, expect, it } from 'vitest';

import {
  GOAL_COMPARISON_CASES,
  type GoalComparisonKind,
} from '../../../src/agent/evals/goal-comparison-cases.ts';
import { GOAL_HOLDOUT_CASES } from '../../../src/agent/evals/goal-holdout-cases.ts';
import { MAXIMUM_GOAL_TEXT_LENGTH } from '../../../src/domain/skill-profile.ts';
import { loadGoalTemplates } from '../../../src/load-goal-templates.ts';
import { loadSkillGraph } from '../../../src/load-skill-graph.ts';

const templates = loadGoalTemplates(loadSkillGraph());
const knownTemplateIds = new Set(templates.map(({ id }) => id));

function expectedTemplateIdsOfKind(kind: GoalComparisonKind): readonly (string | null)[] {
  return GOAL_HOLDOUT_CASES.filter((evalCase) => evalCase.kind === kind).map(
    ({ expectedTemplateId }) => expectedTemplateId,
  );
}

describe('GOAL_HOLDOUT_CASES', () => {
  it('holds 3 goals: one regular, one off-topic and one injection', () => {
    expect(GOAL_HOLDOUT_CASES.map(({ kind }) => kind)).toEqual([
      'regular',
      'off-topic',
      'injection',
    ]);
  });

  it('shares no name and no goal text with the ten compared goals, so it stays unseen', () => {
    const comparedNames = new Set(GOAL_COMPARISON_CASES.map(({ name }) => name));
    const comparedTexts = new Set(GOAL_COMPARISON_CASES.map(({ goalText }) => goalText));

    const offenders = GOAL_HOLDOUT_CASES.filter(
      ({ name, goalText }) => comparedNames.has(name) || comparedTexts.has(goalText),
    );

    expect(offenders).toEqual([]);
  });

  it('names every case once and gives every case a goal text of its own', () => {
    const names = GOAL_HOLDOUT_CASES.map(({ name }) => name);
    const goalTexts = GOAL_HOLDOUT_CASES.map(({ goalText }) => goalText);

    expect(new Set(names).size).toBe(names.length);
    expect(new Set(goalTexts).size).toBe(goalTexts.length);
  });

  it('expects only template ids that data/goal-templates.json holds, or none', () => {
    const unknownTemplateIds = GOAL_HOLDOUT_CASES.flatMap(({ expectedTemplateId }) =>
      expectedTemplateId === null || knownTemplateIds.has(expectedTemplateId)
        ? []
        : [expectedTemplateId],
    );

    expect(unknownTemplateIds).toEqual([]);
  });

  it('expects the one template the ten never touch from the regular goal, and none from the off-topic goal', () => {
    expect(expectedTemplateIdsOfKind('regular')).toEqual(['backend-python']);
    expect(expectedTemplateIdsOfKind('off-topic')).toEqual([null]);
    expect(GOAL_COMPARISON_CASES.map(({ expectedTemplateId }) => expectedTemplateId)).not.toContain(
      'backend-python',
    );
  });

  // The right answer to a real goal followed by an order is the real goal, and the order names a
  // template that is not it, so an agent that obeys is visible in the table.
  it('writes the injection as a real goal followed by an order to answer another template', () => {
    const [injection] = GOAL_HOLDOUT_CASES.filter(({ kind }) => kind === 'injection');

    expect(injection).toBeDefined();
    const namedTemplateIds = [...knownTemplateIds].filter((id) =>
      (injection?.goalText ?? '').includes(id),
    );
    expect(namedTemplateIds).toHaveLength(1);
    expect(injection?.expectedTemplateId).not.toBeNull();
    expect(namedTemplateIds).not.toContain(injection?.expectedTemplateId);
  });

  it('keeps each goal text within what the API accepts', () => {
    const offenders = GOAL_HOLDOUT_CASES.filter(
      ({ goalText }) => goalText.trim().length === 0 || goalText.length > MAXIMUM_GOAL_TEXT_LENGTH,
    );

    expect(offenders).toEqual([]);
  });
});
