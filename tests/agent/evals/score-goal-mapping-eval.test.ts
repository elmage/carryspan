import { describe, expect, it, vi } from 'vitest';

import type { GoalMappingEvalCase } from '../../../src/agent/evals/goal-mapping-cases.ts';
import {
  type EvalCaseScore,
  countKeywordMatches,
  evaluateCase,
  formatEvalReport,
  scoreEvalCase,
  summarizeScores,
} from '../../../src/agent/evals/score-goal-mapping-eval.ts';
import type { LlmGoalMapping, LlmPort, LlmResult } from '../../../src/agent/llm-port.ts';
import { loadGoalTemplates } from '../../../src/load-goal-templates.ts';
import { loadSkillGraph } from '../../../src/load-skill-graph.ts';
import { FAKE_FAILED_CALL, FAKE_SUCCESS_CALL, createFakeLlm } from '../../support/fake-llm.ts';

const RAG = 1319;
const PROMPT_ENGINEERING = 559;
const SQL = 92;

const RAG_CASE: GoalMappingEvalCase = {
  name: 'rag',
  kind: 'template',
  goalText: 'AI engineer building RAG apps',
  expectedTemplateId: 'ai-engineer-rag',
  expectedSkillIds: [RAG, PROMPT_ENGINEERING],
};

const NO_FIT_CASE: GoalMappingEvalCase = {
  name: 'violin',
  kind: 'no-template',
  goalText: 'Become a professional violinist',
  expectedTemplateId: null,
  expectedSkillIds: [],
};

function replyingMapping(overrides: Partial<LlmGoalMapping> = {}): LlmGoalMapping {
  return {
    templateId: 'ai-engineer-rag',
    rationale: 'A RAG role.',
    targets: [
      { skillId: RAG, level: 3 },
      { skillId: PROMPT_ENGINEERING, level: 2 },
    ],
    ...overrides,
  };
}

function replying(overrides: Partial<LlmGoalMapping> = {}): LlmResult {
  return { ok: true, mapping: replyingMapping(overrides), call: FAKE_SUCCESS_CALL };
}

describe('scoreEvalCase', () => {
  it('passes when the template is the expected one and every expected skill is kept', () => {
    expect(scoreEvalCase(RAG_CASE, replying())).toEqual({
      name: 'rag',
      kind: 'template',
      passed: true,
      expectedTemplateId: 'ai-engineer-rag',
      pickedTemplateId: 'ai-engineer-rag',
      missingSkillIds: [],
      failure: null,
      errorDescription: null,
      latencyMilliseconds: 42,
      inputTokens: 1_200,
      outputTokens: 80,
    });
  });

  it('allows targets beyond the expected skills', () => {
    const reply = replying({
      targets: [
        { skillId: RAG, level: 3 },
        { skillId: PROMPT_ENGINEERING, level: 2 },
        { skillId: SQL, level: 1 },
      ],
    });

    expect(scoreEvalCase(RAG_CASE, reply).passed).toBe(true);
  });

  it('fails when the reply names another template', () => {
    const score = scoreEvalCase(RAG_CASE, replying({ templateId: 'data-analyst' }));

    expect(score).toMatchObject({ passed: false, pickedTemplateId: 'data-analyst', failure: null });
  });

  it('fails and names the expected skills that the reply dropped', () => {
    const score = scoreEvalCase(RAG_CASE, replying({ targets: [{ skillId: RAG, level: 3 }] }));

    expect(score).toMatchObject({ passed: false, missingSkillIds: [PROMPT_ENGINEERING] });
  });

  it('passes a goal that fits no template when the reply says so', () => {
    const score = scoreEvalCase(NO_FIT_CASE, replying({ templateId: null, targets: [] }));

    expect(score).toMatchObject({ passed: true, expectedTemplateId: null, pickedTemplateId: null });
  });

  it('fails a goal that fits no template when the reply lists skills anyway', () => {
    const score = scoreEvalCase(
      NO_FIT_CASE,
      replying({ templateId: null, targets: [{ skillId: SQL, level: 1 }] }),
    );

    expect(score).toMatchObject({ passed: false, pickedTemplateId: null, failure: null });
  });

  it('fails a goal that fits no template when the reply names one', () => {
    const score = scoreEvalCase(NO_FIT_CASE, replying());

    expect(score).toMatchObject({ passed: false, pickedTemplateId: 'ai-engineer-rag' });
  });

  it('fails a call that failed, with its failure code and what the call knew', () => {
    const result: LlmResult = { ok: false, failure: 'timeout', call: FAKE_FAILED_CALL };

    expect(scoreEvalCase(RAG_CASE, result)).toEqual({
      name: 'rag',
      kind: 'template',
      passed: false,
      expectedTemplateId: 'ai-engineer-rag',
      pickedTemplateId: null,
      missingSkillIds: [],
      failure: 'timeout',
      errorDescription: null,
      latencyMilliseconds: 7,
      inputTokens: null,
      outputTokens: null,
    });
  });
});

describe('evaluateCase', () => {
  it('asks the port for the goal text and scores the result', async () => {
    const llm = createFakeLlm({ mapping: replyingMapping() });

    const score = await evaluateCase(llm, RAG_CASE);

    expect(llm.goalTexts).toEqual([RAG_CASE.goalText]);
    expect(score).toMatchObject({ name: 'rag', passed: true, failure: null });
  });

  it('scores a port that throws before it returns a promise the same way', async () => {
    const llm: LlmPort = {
      mapGoal: vi.fn<LlmPort['mapGoal']>().mockImplementation(() => {
        throw new TypeError('thrown before any promise exists');
      }),
    };

    const score = await evaluateCase(llm, RAG_CASE);

    expect(score).toMatchObject({
      failure: 'unexpected',
      errorDescription: 'TypeError: thrown before any promise exists',
    });
  });

  it('describes a rejection that is not an Error without guessing what it holds', async () => {
    const llm: LlmPort = {
      mapGoal: vi.fn<LlmPort['mapGoal']>().mockRejectedValue('a plain string'),
    };

    const score = await evaluateCase(llm, RAG_CASE);

    expect(score).toMatchObject({
      failure: 'unexpected',
      errorDescription: 'a value that is not an Error',
    });
  });

  it('scores a port that throws as an unexpected failure, with the error, and goes on', async () => {
    const llm = createFakeLlm({ throws: new TypeError('response body is not a message') });

    const { latencyMilliseconds, ...score } = await evaluateCase(llm, RAG_CASE);

    expect(score).toEqual({
      name: 'rag',
      kind: 'template',
      passed: false,
      expectedTemplateId: 'ai-engineer-rag',
      pickedTemplateId: null,
      missingSkillIds: [],
      failure: 'unexpected',
      errorDescription: 'TypeError: response body is not a message',
      inputTokens: null,
      outputTokens: null,
    });
    expect(Number.isInteger(latencyMilliseconds) && latencyMilliseconds >= 0).toBe(true);
  });
});

describe('summarizeScores', () => {
  const passing = scoreEvalCase(RAG_CASE, replying());
  const failing = scoreEvalCase(RAG_CASE, {
    ok: false,
    failure: 'refusal',
    call: FAKE_FAILED_CALL,
  });

  it('counts the passed cases and the valid replies, and adds up latency and tokens', () => {
    expect(summarizeScores([passing, failing])).toEqual({
      total: 2,
      passed: 1,
      validReplies: 1,
      meanLatencyMilliseconds: 25,
      inputTokens: 1_200,
      outputTokens: 80,
    });
  });

  it('answers zeros for no scores, not NaN', () => {
    expect(summarizeScores([])).toEqual({
      total: 0,
      passed: 0,
      validReplies: 0,
      meanLatencyMilliseconds: 0,
      inputTokens: 0,
      outputTokens: 0,
    });
  });
});

describe('countKeywordMatches', () => {
  const templates = loadGoalTemplates(loadSkillGraph());

  it('counts the cases whose expected template the keyword matcher also picks', () => {
    const cases: readonly GoalMappingEvalCase[] = [
      RAG_CASE,
      NO_FIT_CASE,
      {
        name: 'analyst by the work',
        kind: 'template',
        goalText: 'Turn messy spreadsheets into reports a manager can read',
        expectedTemplateId: 'data-analyst',
        expectedSkillIds: [SQL],
      },
    ];

    expect(countKeywordMatches(cases, templates)).toBe(2);
  });
});

describe('formatEvalReport', () => {
  const passing = scoreEvalCase(RAG_CASE, replying());
  const dropped = scoreEvalCase(RAG_CASE, replying({ targets: [{ skillId: RAG, level: 3 }] }));
  const failed = scoreEvalCase(NO_FIT_CASE, {
    ok: false,
    failure: 'timeout',
    call: FAKE_FAILED_CALL,
  });
  const scores: readonly EvalCaseScore[] = [passing, dropped, failed];
  const lines = formatEvalReport(scores, summarizeScores(scores), 1).split('\n');

  it('names the error of a failure nobody expected', async () => {
    const llm = createFakeLlm({ throws: new RangeError('out of range') });
    const unexpected = await evaluateCase(llm, NO_FIT_CASE);

    const report = formatEvalReport([unexpected], summarizeScores([unexpected]), 0);

    expect(report).toMatch(
      /^FAIL +violin: expected no template, call failed: unexpected: RangeError: out of range \(/,
    );
  });

  it('has one line per case that starts with its verdict and name', () => {
    expect(lines.slice(0, 3)).toEqual([
      expect.stringMatching(/^PASS +rag: expected ai-engineer-rag, got ai-engineer-rag \(/),
      expect.stringMatching(
        /^FAIL +rag: expected ai-engineer-rag, got ai-engineer-rag; missing skills 559 \(/,
      ),
      expect.stringMatching(/^FAIL +violin: expected no template, call failed: timeout \(/),
    ]);
  });

  it('ends with the totals of the agent and of the keyword matcher', () => {
    expect(lines.slice(-2)).toEqual([
      'Agent: 1 of 3 cases passed, 2 of 3 replies valid, mean latency 30 ms, 2400 input and 160 output tokens.',
      'Keyword matcher: 1 of 3 cases got the expected template.',
    ]);
  });
});
