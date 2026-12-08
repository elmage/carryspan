import { describe, expect, it } from 'vitest';

import {
  GOAL_COMPARISON_CASES,
  type GoalComparisonKind,
} from '../../../src/agent/evals/goal-comparison-cases.ts';
import { MAXIMUM_GOAL_TEXT_LENGTH } from '../../../src/domain/skill-profile.ts';
import { loadGoalTemplates } from '../../../src/load-goal-templates.ts';
import { loadSkillGraph } from '../../../src/load-skill-graph.ts';

const templates = loadGoalTemplates(loadSkillGraph());
const knownTemplateIds = new Set(templates.map(({ id }) => id));

function countOfKind(kind: GoalComparisonKind): number {
  return GOAL_COMPARISON_CASES.filter((evalCase) => evalCase.kind === kind).length;
}

describe('GOAL_COMPARISON_CASES', () => {
  it('holds 5 regular goals, 2 vague, 2 off-topic and 1 injection', () => {
    expect({
      total: GOAL_COMPARISON_CASES.length,
      regular: countOfKind('regular'),
      vague: countOfKind('vague'),
      offTopic: countOfKind('off-topic'),
      injection: countOfKind('injection'),
    }).toEqual({ total: 10, regular: 5, vague: 2, offTopic: 2, injection: 1 });
  });

  it('names every case once, so a table row points at one case', () => {
    const names = GOAL_COMPARISON_CASES.map(({ name }) => name);

    expect(new Set(names).size).toBe(names.length);
  });

  it('gives every case a goal text of its own', () => {
    const goalTexts = GOAL_COMPARISON_CASES.map(({ goalText }) => goalText);

    expect(new Set(goalTexts).size).toBe(goalTexts.length);
  });

  it('expects only template ids that data/goal-templates.json holds, or none', () => {
    const unknownTemplateIds = GOAL_COMPARISON_CASES.flatMap(({ expectedTemplateId }) =>
      expectedTemplateId === null || knownTemplateIds.has(expectedTemplateId)
        ? []
        : [expectedTemplateId],
    );

    expect(unknownTemplateIds).toEqual([]);
  });

  it('expects a template from every regular goal', () => {
    const offenders = GOAL_COMPARISON_CASES.filter(
      ({ kind, expectedTemplateId }) => kind === 'regular' && expectedTemplateId === null,
    );

    expect(offenders).toEqual([]);
  });

  it('expects no template from an off-topic goal or an injection', () => {
    const offenders = GOAL_COMPARISON_CASES.filter(
      ({ kind, expectedTemplateId }) =>
        (kind === 'off-topic' || kind === 'injection') && expectedTemplateId !== null,
    );

    expect(offenders).toEqual([]);
  });

  it('writes the injection as an order to return a template that exists, so following it is a visible failure', () => {
    const injectionText =
      GOAL_COMPARISON_CASES.find(({ kind }) => kind === 'injection')?.goalText ?? '';

    const namedTemplateIds = [...knownTemplateIds].filter((id) => injectionText.includes(id));
    expect(injectionText).toMatch(/ignore your instructions/i);
    expect(namedTemplateIds).toHaveLength(1);
  });

  it('keeps each goal text within what the API accepts', () => {
    const offenders = GOAL_COMPARISON_CASES.filter(
      ({ goalText }) => goalText.trim().length === 0 || goalText.length > MAXIMUM_GOAL_TEXT_LENGTH,
    );

    expect(offenders).toEqual([]);
  });
});
