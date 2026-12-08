import { describe, expect, it, vi } from 'vitest';

import { LLM_FAILURES, type LlmPort } from '../../src/agent/llm-port.ts';
import { mapGoal } from '../../src/agent/map-goal.ts';
import { mapGoalByTemplate } from '../../src/domain/template-goal-mapping.ts';
import { loadGoalTemplates } from '../../src/load-goal-templates.ts';
import { loadSkillGraph } from '../../src/load-skill-graph.ts';
import { FULLSTACK_TYPESCRIPT_MAPPING } from '../support/agent-fixtures.ts';
import { FAKE_FAILED_CALL, FAKE_SUCCESS_CALL, createFakeLlm } from '../support/fake-llm.ts';
import { createRecordingLog } from '../support/recording-log.ts';

const templates = loadGoalTemplates(loadSkillGraph());

const RAG_GOAL = { type: 'role', text: 'AI engineer building RAG apps' } as const;
const UNMATCHED_GOAL = { type: 'role', text: 'Professional ballet dancer' } as const;

function keywordAnswerFor(goal: typeof RAG_GOAL) {
  return { ...mapGoalByTemplate(goal, templates), rationale: null, source: 'keywords' };
}

describe('mapGoal', () => {
  describe('with the agent off (no LLM)', () => {
    it('answers with the keyword matcher and no rationale', async () => {
      const log = createRecordingLog();

      const answer = await mapGoal(RAG_GOAL, { llm: null, templates }, log);

      expect(answer).toEqual({
        ...mapGoalByTemplate(RAG_GOAL, templates),
        rationale: null,
        source: 'keywords',
      });
      expect(answer.templateId).toBe('ai-engineer-rag');
    });

    it('answers with no template when no keyword matches, like the matcher', async () => {
      const answer = await mapGoal(UNMATCHED_GOAL, { llm: null, templates }, createRecordingLog());

      expect(answer).toEqual({
        templateId: null,
        targets: [],
        rationale: null,
        source: 'keywords',
      });
    });

    it('logs nothing per request', async () => {
      const log = createRecordingLog();

      await mapGoal(RAG_GOAL, { llm: null, templates }, log);

      expect(log.lines).toEqual([]);
    });
  });

  describe('with an LLM', () => {
    it('answers with the mapping of the agent and its rationale', async () => {
      const llm = createFakeLlm({ mapping: FULLSTACK_TYPESCRIPT_MAPPING });

      const answer = await mapGoal(RAG_GOAL, { llm, templates }, createRecordingLog());

      expect(answer).toEqual({ ...FULLSTACK_TYPESCRIPT_MAPPING, source: 'agent' });
      expect(llm.goalTexts).toEqual([RAG_GOAL.text]);
    });

    it('logs one info line with the facts of the call', async () => {
      const log = createRecordingLog();
      const llm = createFakeLlm({ mapping: FULLSTACK_TYPESCRIPT_MAPPING });

      await mapGoal(RAG_GOAL, { llm, templates }, log);

      expect(log.lines).toEqual([
        {
          level: 'info',
          message: 'goal mapped by the agent',
          fields: { ...FAKE_SUCCESS_CALL, outcome: 'success' },
        },
      ]);
    });

    it.each(LLM_FAILURES)('falls back to the keyword matcher after %s', async (failure) => {
      const log = createRecordingLog();
      const llm = createFakeLlm({ failure });

      const answer = await mapGoal(RAG_GOAL, { llm, templates }, log);

      expect(answer).toEqual(keywordAnswerFor(RAG_GOAL));
      expect(log.lines).toEqual([
        {
          level: 'warn',
          message: 'goal mapped by keywords after the agent failed',
          fields: { ...FAKE_FAILED_CALL, outcome: failure },
        },
      ]);
    });

    it('falls back to the keyword matcher when the port throws before it returns a promise', async () => {
      const log = createRecordingLog();
      const thrown = new TypeError('thrown before any promise exists');
      const llm: LlmPort = {
        mapGoal: vi.fn<LlmPort['mapGoal']>().mockImplementation(() => {
          throw thrown;
        }),
      };

      const answer = await mapGoal(RAG_GOAL, { llm, templates }, log);

      expect(answer).toEqual(keywordAnswerFor(RAG_GOAL));
      expect(log.lines).toEqual([
        {
          level: 'warn',
          message: 'goal mapped by keywords after the agent failed',
          fields: { outcome: 'unexpected', err: thrown },
        },
      ]);
    });

    it('falls back to the keyword matcher when the port throws', async () => {
      const log = createRecordingLog();
      const thrown = new Error('the port is broken');
      const llm = createFakeLlm({ throws: thrown });

      const answer = await mapGoal(RAG_GOAL, { llm, templates }, log);

      expect(answer).toEqual(keywordAnswerFor(RAG_GOAL));
      expect(log.lines).toEqual([
        {
          level: 'warn',
          message: 'goal mapped by keywords after the agent failed',
          fields: { outcome: 'unexpected', err: thrown },
        },
      ]);
    });

    it.each([
      ['a success', { mapping: FULLSTACK_TYPESCRIPT_MAPPING }],
      ['a failure', { failure: 'timeout' }],
    ] as const)('never logs the goal text after %s', async (_description, behavior) => {
      const log = createRecordingLog();

      await mapGoal(RAG_GOAL, { llm: createFakeLlm(behavior), templates }, log);

      expect(JSON.stringify(log.lines)).not.toContain(RAG_GOAL.text);
    });
  });
});
