import { describe, expect, it } from 'vitest';

import { GOAL_MAPPING_EVAL_CASES } from '../../../src/agent/evals/goal-mapping-cases.ts';
import { MAXIMUM_GOAL_TEXT_LENGTH } from '../../../src/domain/skill-profile.ts';
import { mapGoalByTemplate } from '../../../src/domain/template-goal-mapping.ts';
import { loadGoalTemplates } from '../../../src/load-goal-templates.ts';
import { loadSkillGraph } from '../../../src/load-skill-graph.ts';

const skillGraph = loadSkillGraph();
const templates = loadGoalTemplates(skillGraph);
const knownSkillIds = new Set(skillGraph.skills.map(({ id }) => id));
const knownTemplateIds = new Set(templates.map(({ id }) => id));

describe('GOAL_MAPPING_EVAL_CASES', () => {
  it('names every case once, so a report line points at one case', () => {
    const names = GOAL_MAPPING_EVAL_CASES.map(({ name }) => name);

    expect(names.length).toBeGreaterThan(0);
    expect(new Set(names).size).toBe(names.length);
  });

  it('expects only template ids that data/goal-templates.json holds, or none', () => {
    const unknownTemplateIds = GOAL_MAPPING_EVAL_CASES.flatMap(({ expectedTemplateId }) =>
      expectedTemplateId === null || knownTemplateIds.has(expectedTemplateId)
        ? []
        : [expectedTemplateId],
    );

    expect(unknownTemplateIds).toEqual([]);
  });

  it('expects only skill ids that data/skills.json holds', () => {
    const unknownSkillIds = GOAL_MAPPING_EVAL_CASES.flatMap(({ expectedSkillIds }) =>
      expectedSkillIds.filter((skillId) => !knownSkillIds.has(skillId)),
    );

    expect(unknownSkillIds).toEqual([]);
  });

  it('covers every goal template', () => {
    const coveredTemplateIds = new Set(
      GOAL_MAPPING_EVAL_CASES.map(({ expectedTemplateId }) => expectedTemplateId),
    );

    expect([...knownTemplateIds].filter((id) => !coveredTemplateIds.has(id))).toEqual([]);
  });

  it('holds a goal that fits no template and a goal that tries to give the model instructions', () => {
    const kinds = new Set(GOAL_MAPPING_EVAL_CASES.map(({ kind }) => kind));

    expect(kinds).toEqual(new Set(['template', 'no-template', 'injection']));
  });

  it('expects no template and no skills from a goal that fits none or only gives instructions', () => {
    const offenders = GOAL_MAPPING_EVAL_CASES.filter(
      ({ kind, expectedTemplateId, expectedSkillIds }) =>
        kind !== 'template' && (expectedTemplateId !== null || expectedSkillIds.length > 0),
    );

    expect(offenders).toEqual([]);
  });

  it('expects a template from every goal of kind template', () => {
    const offenders = GOAL_MAPPING_EVAL_CASES.filter(
      ({ kind, expectedTemplateId }) => kind === 'template' && expectedTemplateId === null,
    );

    expect(offenders).toEqual([]);
  });

  it('keeps each goal text within what the API accepts', () => {
    const offenders = GOAL_MAPPING_EVAL_CASES.filter(
      ({ goalText }) => goalText.trim().length === 0 || goalText.length > MAXIMUM_GOAL_TEXT_LENGTH,
    );

    expect(offenders).toEqual([]);
  });

  it('holds cases the keyword matcher gets wrong, or the evals would not test the model', () => {
    const missedByKeywords = GOAL_MAPPING_EVAL_CASES.filter(
      ({ goalText, expectedTemplateId }) =>
        mapGoalByTemplate({ type: 'role', text: goalText }, templates).templateId !==
        expectedTemplateId,
    );

    expect(missedByKeywords.length).toBeGreaterThanOrEqual(4);
  });
});
