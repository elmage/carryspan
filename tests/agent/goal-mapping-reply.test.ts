import { describe, expect, it } from 'vitest';

import { validateGoalMappingReply } from '../../src/agent/goal-mapping-reply.ts';
import { loadGoalTemplates } from '../../src/load-goal-templates.ts';
import { loadSkillGraph } from '../../src/load-skill-graph.ts';

const skillGraph = loadSkillGraph();
const templates = loadGoalTemplates(skillGraph);

const TYPESCRIPT = 26;
const REACT = 9;
// A target of two templates, in skills.json, but in no entry of data/skill-overlay.json.
const POSTGRESQL = 14;
const UNKNOWN_SKILL_ID = 999_999;
const MAXIMUM_RATIONALE_LENGTH = 240;
const MAXIMUM_TARGETS = 20;

const VALID_REPLY = {
  templateId: 'fullstack-typescript',
  rationale: 'A full stack TypeScript role is the closest template.',
  targets: [
    { skillId: TYPESCRIPT, level: 3 },
    { skillId: REACT, level: 3 },
  ],
} as const;

function validate(reply: unknown) {
  return validateGoalMappingReply(reply, templates, skillGraph);
}

function withTargets(targets: readonly object[]): object {
  return { ...VALID_REPLY, targets };
}

function targetsOfDistinctSkills(count: number): readonly object[] {
  return skillGraph.skills.slice(0, count).map(({ id }) => ({ skillId: id, level: 1 }));
}

describe('validateGoalMappingReply', () => {
  describe('a valid reply', () => {
    it('is returned as the mapping', () => {
      expect(validate(VALID_REPLY)).toEqual({ ok: true, mapping: VALID_REPLY });
    });

    it('may name a skill that no overlay entry mentions', () => {
      const reply = withTargets([{ skillId: POSTGRESQL, level: 2 }]);

      expect(validate(reply)).toEqual({ ok: true, mapping: reply });
    });

    it('may say that no template fits, with no targets', () => {
      const reply = {
        templateId: null,
        rationale: 'No template fits a ballet dancer.',
        targets: [],
      };

      expect(validate(reply)).toEqual({ ok: true, mapping: reply });
    });

    it('has its rationale trimmed', () => {
      const reply = { ...VALID_REPLY, rationale: '  It fits.\n' };

      expect(validate(reply)).toMatchObject({ ok: true, mapping: { rationale: 'It fits.' } });
    });

    it('may have a rationale of the maximum length and the maximum number of targets', () => {
      const reply = {
        ...VALID_REPLY,
        rationale: 'x'.repeat(MAXIMUM_RATIONALE_LENGTH),
        targets: targetsOfDistinctSkills(MAXIMUM_TARGETS),
      };

      expect(validate(reply)).toEqual({ ok: true, mapping: reply });
    });
  });

  describe('an invalid reply', () => {
    it.each([
      ['a string', 'not an object'],
      ['null', null],
      ['a missing template id', { rationale: 'It fits.', targets: [] }],
      ['an extra key', { ...VALID_REPLY, reasoning: 'step by step' }],
      ['an empty rationale', { ...VALID_REPLY, rationale: '   ' }],
      [
        'a rationale over the maximum length',
        { ...VALID_REPLY, rationale: 'x'.repeat(MAXIMUM_RATIONALE_LENGTH + 1) },
      ],
      ['a level of 0', withTargets([{ skillId: TYPESCRIPT, level: 0 }])],
      ['a level of 5', withTargets([{ skillId: TYPESCRIPT, level: 5 }])],
      ['a skill id that is not an integer', withTargets([{ skillId: 2.5, level: 3 }])],
      ['a target with an extra key', withTargets([{ skillId: TYPESCRIPT, level: 3, why: 'x' }])],
      ['too many targets', withTargets(targetsOfDistinctSkills(MAXIMUM_TARGETS + 1))],
    ])('is rejected as invalid-reply for %s', (_description, reply) => {
      expect(validate(reply)).toEqual({ ok: false, failure: 'invalid-reply' });
    });

    it('is rejected as invalid-reply for a repeated skill id', () => {
      const reply = withTargets([
        { skillId: TYPESCRIPT, level: 2 },
        { skillId: TYPESCRIPT, level: 3 },
      ]);

      expect(validate(reply)).toEqual({ ok: false, failure: 'invalid-reply' });
    });

    it('is rejected as unknown-template for a template id that does not exist', () => {
      const reply = { ...VALID_REPLY, templateId: 'ballet-dancer' };

      expect(validate(reply)).toEqual({ ok: false, failure: 'unknown-template' });
    });

    it('is rejected whole as unknown-skill when one target names a skill that does not exist', () => {
      const reply = withTargets([
        { skillId: TYPESCRIPT, level: 3 },
        { skillId: UNKNOWN_SKILL_ID, level: 3 },
      ]);

      expect(validate(reply)).toEqual({ ok: false, failure: 'unknown-skill' });
    });

    it('reports an unknown template before an unknown skill', () => {
      const reply = {
        ...VALID_REPLY,
        templateId: 'ballet-dancer',
        targets: [{ skillId: UNKNOWN_SKILL_ID, level: 3 }],
      };

      expect(validate(reply)).toEqual({ ok: false, failure: 'unknown-template' });
    });

    it('reports an unknown skill before a repeated one', () => {
      const reply = withTargets([
        { skillId: UNKNOWN_SKILL_ID, level: 2 },
        { skillId: UNKNOWN_SKILL_ID, level: 3 },
      ]);

      expect(validate(reply)).toEqual({ ok: false, failure: 'unknown-skill' });
    });
  });
});
