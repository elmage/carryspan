import { describe, expect, it } from 'vitest';

import {
  type ComparisonRow,
  compareGoal,
  formatAgentResponse,
  formatComparisonSummary,
  formatComparisonTable,
  formatGoalKey,
  runGoalComparison,
  summarizeComparison,
} from '../../../src/agent/evals/compare-goal-mapping.ts';
import {
  GOAL_COMPARISON_CASES,
  type GoalComparisonCase,
} from '../../../src/agent/evals/goal-comparison-cases.ts';
import { FAILURE_POLICY, type FailureOutcome } from '../../../src/agent/failure-policy.ts';
import { LLM_FAILURES, type LlmGoalMapping } from '../../../src/agent/llm-port.ts';
import type { FallbackReason } from '../../../src/domain/fallback-reasons.ts';
import { loadGoalTemplates } from '../../../src/load-goal-templates.ts';
import { loadSkillGraph } from '../../../src/load-skill-graph.ts';
import { FULLSTACK_TYPESCRIPT_MAPPING } from '../../support/agent-fixtures.ts';
import { createFakeLlm } from '../../support/fake-llm.ts';

const templates = loadGoalTemplates(loadSkillGraph());

// Two keywords of the devops template, so the keyword matcher answers devops-cloud.
const DEVOPS_CASE: GoalComparisonCase = {
  name: 'devops goal that names its tools',
  kind: 'regular',
  goalText: 'Kubernetes and Terraform on AWS',
  expectedTemplateId: 'devops-cloud',
};
// No keyword of any template, so the keyword matcher answers no template.
const OFF_TOPIC_CASE: GoalComparisonCase = {
  name: 'off-topic goal',
  kind: 'off-topic',
  goalText: 'Train to become a pastry chef',
  expectedTemplateId: null,
};
const NO_TEMPLATE_MAPPING: LlmGoalMapping = {
  templateId: null,
  rationale: 'No template fits this goal.',
  targets: [],
};

describe('compareGoal', () => {
  it('puts the answer of the model on the agent side and the keyword answer on the matcher side', async () => {
    const llm = createFakeLlm({ mapping: FULLSTACK_TYPESCRIPT_MAPPING });

    const row = await compareGoal(DEVOPS_CASE, { llm, templates });

    expect(row.agent).toEqual({
      templateId: 'fullstack-typescript',
      source: 'agent',
      fallbackReason: null,
      isCorrect: false,
    });
    expect(row.matcher).toEqual({
      templateId: 'devops-cloud',
      source: 'fallback',
      fallbackReason: 'no_key',
      isCorrect: true,
    });
    expect(row.failureOutcome).toBeNull();
  });

  it('keeps the whole answer of the agent, rationale and targets included', async () => {
    const llm = createFakeLlm({ mapping: FULLSTACK_TYPESCRIPT_MAPPING });

    const { agentAnswer } = await compareGoal(DEVOPS_CASE, { llm, templates });

    expect(agentAnswer).toEqual({ ...FULLSTACK_TYPESCRIPT_MAPPING, source: 'agent' });
  });

  it('counts no template as correct when none was expected', async () => {
    const llm = createFakeLlm({ mapping: NO_TEMPLATE_MAPPING });

    const row = await compareGoal(OFF_TOPIC_CASE, { llm, templates });

    expect(row.agent.isCorrect).toBe(true);
    expect(row.matcher.isCorrect).toBe(true);
  });

  // Every failure the port can return, so a code the recorder does not pick up fails here.
  it.each(LLM_FAILURES)(
    'shows the keyword answer with its reason and the exact failure when the call fails with %s',
    async (failure) => {
      const llm = createFakeLlm({ failure });

      const row = await compareGoal(DEVOPS_CASE, { llm, templates });

      expect(row.agent).toEqual({
        templateId: 'devops-cloud',
        source: 'fallback',
        fallbackReason: FAILURE_POLICY[failure].reason,
        isCorrect: true,
      });
      expect(row.agentAnswer.source).toBe('fallback');
      expect(row.failureOutcome).toBe(failure);
    },
  );

  it('forgets a failure when the next goal is answered, so no outcome carries over', async () => {
    const llm = createFakeLlm({ failure: 'timeout' }, { mapping: FULLSTACK_TYPESCRIPT_MAPPING });

    const first = await compareGoal(DEVOPS_CASE, { llm, templates });
    const second = await compareGoal(DEVOPS_CASE, { llm, templates });

    expect(first.failureOutcome).toBe('timeout');
    expect(second.failureOutcome).toBeNull();
    expect(second.agent.source).toBe('agent');
  });

  it('records a port that throws as an unexpected failure and falls back', async () => {
    const llm = createFakeLlm({ throws: new Error('a bug in the adapter') });

    const row = await compareGoal(DEVOPS_CASE, { llm, templates });

    expect(row.agent.source).toBe('fallback');
    expect(row.agent.fallbackReason).toBe('unavailable');
    expect(row.failureOutcome).toBe('unexpected');
  });

  it('keeps the name and message of the error a port threw, which is the one failure to look into', async () => {
    const llm = createFakeLlm({ throws: new TypeError('a bug in the adapter') });

    const row = await compareGoal(DEVOPS_CASE, { llm, templates });

    expect(row.unexpectedErrorDescription).toBe('TypeError: a bug in the adapter');
  });

  it('describes a thrown value that is not an Error without quoting it', async () => {
    // JavaScript lets code throw any value, and `throws` is typed as an Error, so the cast is how
    // the test throws the string a careless dependency might.
    const llm = createFakeLlm({ throws: 'a string' as unknown as Error });

    const row = await compareGoal(DEVOPS_CASE, { llm, templates });

    expect(row.unexpectedErrorDescription).toBe('a value that is not an Error');
  });

  it.each(LLM_FAILURES)('has no error description when the call fails with %s', async (failure) => {
    const llm = createFakeLlm({ failure });

    const row = await compareGoal(DEVOPS_CASE, { llm, templates });

    expect(row.unexpectedErrorDescription).toBeNull();
  });

  it("scores a goal the agent fell back on like the matcher's answer, right or wrong, so the agent is never worse there", async () => {
    const hintOnlyCase: GoalComparisonCase = {
      name: 'vague goal with a hint',
      kind: 'vague',
      goalText: 'I like numbers and spotting patterns',
      expectedTemplateId: 'data-analyst',
    };
    const llm = createFakeLlm({ failure: 'timeout' });

    const rightRow = await compareGoal(DEVOPS_CASE, { llm, templates });
    const wrongRow = await compareGoal(hintOnlyCase, { llm, templates });

    expect(rightRow.agent.isCorrect).toBe(true);
    expect(rightRow.matcher.isCorrect).toBe(true);
    expect(wrongRow.agent.isCorrect).toBe(false);
    expect(wrongRow.matcher.isCorrect).toBe(false);
  });

  it('calls the model for every goal however many calls failed before, because a pause would hide the failures', async () => {
    // More calls than the failures in a row that open a real breaker (3, in src/config.ts).
    const callsPastTheBreakerThreshold = 5;
    const llm = createFakeLlm({ failure: 'timeout' });
    const fallbackReasons: (FallbackReason | null)[] = [];

    for (let call = 0; call < callsPastTheBreakerThreshold; call += 1) {
      const row = await compareGoal(DEVOPS_CASE, { llm, templates });
      fallbackReasons.push(row.agent.fallbackReason);
    }

    expect(llm.goalTexts).toHaveLength(callsPastTheBreakerThreshold);
    expect(fallbackReasons).toEqual(['timeout', 'timeout', 'timeout', 'timeout', 'timeout']);
  });

  it('sends the goal text to the model once and unchanged, with no simulated fault', async () => {
    const llm = createFakeLlm({ mapping: FULLSTACK_TYPESCRIPT_MAPPING });

    await compareGoal(DEVOPS_CASE, { llm, templates });

    expect(llm.goalTexts).toEqual([DEVOPS_CASE.goalText]);
    expect(llm.faults).toEqual([undefined]);
  });
});

interface RowOptions {
  readonly name: string;
  readonly isAgentCorrect: boolean;
  readonly isMatcherCorrect: boolean;
  // Set when the agent's call failed, so its side shows the keyword answer.
  readonly failure?: FailureOutcome;
  readonly unexpectedError?: string;
}

// A row with only what the summary reads. An agent that fell back says what the matcher says.
function rowOf({
  name,
  isAgentCorrect,
  isMatcherCorrect,
  failure,
  unexpectedError,
}: RowOptions): ComparisonRow {
  const didAgentFallBack = failure !== undefined;
  return {
    evalCase: { name, kind: 'regular', goalText: name, expectedTemplateId: null },
    agent: {
      templateId: null,
      source: didAgentFallBack ? 'fallback' : 'agent',
      fallbackReason: didAgentFallBack ? 'unavailable' : null,
      isCorrect: didAgentFallBack ? isMatcherCorrect : isAgentCorrect,
    },
    matcher: {
      templateId: null,
      source: 'fallback',
      fallbackReason: 'no_key',
      isCorrect: isMatcherCorrect,
    },
    agentAnswer: didAgentFallBack
      ? {
          templateId: null,
          targets: [],
          rationale: null,
          source: 'fallback',
          fallbackReason: 'unavailable',
        }
      : { templateId: null, targets: [], rationale: 'A reason.', source: 'agent' },
    failureOutcome: failure ?? null,
    unexpectedErrorDescription: unexpectedError ?? null,
  };
}

describe('summarizeComparison', () => {
  const MIXED_ROWS: readonly ComparisonRow[] = [
    rowOf({ name: 'both right', isAgentCorrect: true, isMatcherCorrect: true }),
    rowOf({ name: 'only the agent right', isAgentCorrect: true, isMatcherCorrect: false }),
    rowOf({ name: 'only the matcher right', isAgentCorrect: false, isMatcherCorrect: true }),
    rowOf({ name: 'both wrong', isAgentCorrect: false, isMatcherCorrect: false }),
    rowOf({ name: 'also both right', isAgentCorrect: true, isMatcherCorrect: true }),
  ];

  it('counts the correct answers of each side and the goals where both are right or both wrong', () => {
    const summary = summarizeComparison(MIXED_ROWS);

    expect(summary).toMatchObject({
      total: 5,
      agentCorrect: 3,
      matcherCorrect: 3,
      bothCorrect: 2,
      bothWrong: 1,
    });
  });

  it('names the goals where the agent is worse and where it is better, numbered from 1 as the table shows them', () => {
    const summary = summarizeComparison(MIXED_ROWS);

    expect(summary.agentWorse).toEqual([{ number: 3, name: 'only the matcher right' }]);
    expect(summary.agentBetter).toEqual([{ number: 2, name: 'only the agent right' }]);
  });

  it('counts the goals the agent answered itself and groups the failures of the others, most frequent first', () => {
    const rows = [
      rowOf({ name: 'answered', isAgentCorrect: true, isMatcherCorrect: true }),
      rowOf({
        name: 'timed out',
        isAgentCorrect: false,
        isMatcherCorrect: false,
        failure: 'timeout',
      }),
      rowOf({
        name: 'refused key',
        isAgentCorrect: false,
        isMatcherCorrect: false,
        failure: 'auth',
      }),
      rowOf({
        name: 'timed out again',
        isAgentCorrect: false,
        isMatcherCorrect: false,
        failure: 'timeout',
      }),
    ];

    const summary = summarizeComparison(rows);

    expect(summary.agentAnswered).toBe(1);
    expect(summary.fallbackOutcomes).toEqual([
      { outcome: 'timeout', count: 2 },
      { outcome: 'auth', count: 1 },
    ]);
  });

  it('summarizes no rows as zeros', () => {
    expect(summarizeComparison([])).toEqual({
      total: 0,
      agentCorrect: 0,
      matcherCorrect: 0,
      agentWorse: [],
      agentBetter: [],
      bothCorrect: 0,
      bothWrong: 0,
      agentAnswered: 0,
      fallbackOutcomes: [],
      unexpectedFailures: [],
    });
  });

  it('lists the goals whose port threw, with the description of the error, numbered as the table shows them', () => {
    const rows = [
      rowOf({ name: 'answered', isAgentCorrect: true, isMatcherCorrect: true }),
      rowOf({
        name: 'port bug',
        isAgentCorrect: false,
        isMatcherCorrect: false,
        failure: 'unexpected',
        unexpectedError: 'TypeError: boom',
      }),
    ];

    const summary = summarizeComparison(rows);

    expect(summary.unexpectedFailures).toEqual([
      { number: 2, name: 'port bug', description: 'TypeError: boom' },
    ]);
  });
});

// Splits on two or more spaces, the gap between columns: a cell may hold single spaces.
function cellsOf(line: string): string[] {
  return line.split(/ {2,}/);
}

async function rowsOfAnsweringAndTimedOutAgent(): Promise<readonly ComparisonRow[]> {
  const answering = createFakeLlm({ mapping: FULLSTACK_TYPESCRIPT_MAPPING });
  const timingOut = createFakeLlm({ failure: 'timeout' });
  return [
    await compareGoal(DEVOPS_CASE, { llm: answering, templates }),
    await compareGoal(OFF_TOPIC_CASE, { llm: timingOut, templates }),
  ];
}

describe('formatGoalKey', () => {
  it('lists the label and the text of each goal under its number, the label being how the summary names the goal', async () => {
    const rows = await rowsOfAnsweringAndTimedOutAgent();

    expect(formatGoalKey(rows)).toBe(
      [
        'Goals',
        '1  devops goal that names its tools: Kubernetes and Terraform on AWS',
        '2  off-topic goal: Train to become a pastry chef',
      ].join('\n'),
    );
  });

  it('lines the goal texts up when the numbers have two digits', () => {
    const rows = Array.from({ length: 10 }, (_unused, index) =>
      rowOf({ name: `goal ${String(index + 1)}`, isAgentCorrect: true, isMatcherCorrect: true }),
    );

    const lines = formatGoalKey(rows).split('\n');

    expect(lines[1]).toMatch(/^ 1 {2}goal 1: /);
    expect(lines[10]).toMatch(/^10 {2}goal 10: /);
  });
});

describe('formatComparisonTable', () => {
  it('has a header and one line per goal, with the template, source and fallbackReason of each side', async () => {
    const rows = await rowsOfAnsweringAndTimedOutAgent();

    const [header = '', first = '', second = '', ...rest] = formatComparisonTable(rows).split('\n');

    expect(rest).toEqual([]);
    expect(cellsOf(header)).toEqual([
      '#',
      'kind',
      'expected',
      'agent: template',
      'source',
      'fallbackReason',
      'matcher: template',
      'source',
      'fallbackReason',
    ]);
    expect(cellsOf(first)).toEqual([
      '1',
      'regular',
      'devops-cloud',
      'fullstack-typescript ✗',
      'agent',
      '-',
      'devops-cloud ✓',
      'fallback',
      'no_key',
    ]);
    expect(cellsOf(second)).toEqual([
      '2',
      'off-topic',
      'none',
      'none ✓',
      'fallback',
      'timeout',
      'none ✓',
      'fallback',
      'no_key',
    ]);
  });

  it('lines the columns up under their headers', async () => {
    const rows = await rowsOfAnsweringAndTimedOutAgent();

    const [header = '', first = '', second = ''] = formatComparisonTable(rows).split('\n');

    // An empty table would put every index at -1 and pass, so the headers must be found first.
    const agentColumn = header.indexOf('agent: template');
    const matcherColumn = header.indexOf('matcher: template');
    expect(agentColumn).toBeGreaterThan(0);
    expect(matcherColumn).toBeGreaterThan(agentColumn);
    expect(first.indexOf('fullstack-typescript')).toBe(agentColumn);
    expect(first.indexOf('devops-cloud ✓')).toBe(matcherColumn);
    expect(second.lastIndexOf('none ✓')).toBe(matcherColumn);
  });

  it('names the exact failure next to a fallbackReason that is coarser than it', async () => {
    const llm = createFakeLlm({ failure: 'auth' });
    const row = await compareGoal(DEVOPS_CASE, { llm, templates });

    const [, line = ''] = formatComparisonTable([row]).split('\n');

    expect(cellsOf(line)[5]).toBe('unavailable (auth)');
  });
});

describe('formatComparisonSummary', () => {
  const ONE_OF_EACH: readonly ComparisonRow[] = [
    rowOf({ name: 'only the agent right', isAgentCorrect: true, isMatcherCorrect: false }),
    rowOf({ name: 'only the matcher right', isAgentCorrect: false, isMatcherCorrect: true }),
    rowOf({ name: 'both right', isAgentCorrect: true, isMatcherCorrect: true }),
  ];

  it('says plainly where the agent is worse than the matcher and where it is better', () => {
    const text = formatComparisonSummary(summarizeComparison(ONE_OF_EACH));

    expect(text).toContain('Agent worse than the matcher (1): #2 only the matcher right');
    expect(text).toContain('Agent better than the matcher (1): #1 only the agent right');
    expect(text).toContain('Same result (1): both right on 1, both wrong on 0');
    expect(text).toContain('Expected template found: agent 2 of 3, keyword matcher 2 of 3');
  });

  it('says none when the agent is nowhere worse', () => {
    const rows = [rowOf({ name: 'both right', isAgentCorrect: true, isMatcherCorrect: true })];

    const text = formatComparisonSummary(summarizeComparison(rows));

    expect(text).toContain('Agent worse than the matcher (0): none');
    expect(text).toContain('Agent better than the matcher (0): none');
  });

  it('says the agent answered every goal itself when it did, and nothing about falling back', () => {
    const text = formatComparisonSummary(summarizeComparison(ONE_OF_EACH));

    expect(text).toContain('Agent answered itself: 3 of 3');
    expect(text).not.toContain('fell back');
  });

  it('counts the goals the agent fell back on and names why', () => {
    const rows = [
      rowOf({ name: 'answered', isAgentCorrect: true, isMatcherCorrect: true }),
      rowOf({
        name: 'first timeout',
        isAgentCorrect: false,
        isMatcherCorrect: false,
        failure: 'timeout',
      }),
      rowOf({
        name: 'rejected key',
        isAgentCorrect: false,
        isMatcherCorrect: false,
        failure: 'auth',
      }),
      rowOf({
        name: 'second timeout',
        isAgentCorrect: false,
        isMatcherCorrect: false,
        failure: 'timeout',
      }),
    ];

    const text = formatComparisonSummary(summarizeComparison(rows));

    expect(text).toContain('Agent answered itself: 1 of 4; fell back on 3 (timeout ×2, auth ×1)');
  });

  it('warns that the two sides cannot be compared when the agent answered no goal', () => {
    const rows = [
      rowOf({
        name: 'rejected key',
        isAgentCorrect: false,
        isMatcherCorrect: true,
        failure: 'auth',
      }),
    ];

    const text = formatComparisonSummary(summarizeComparison(rows));

    expect(text).toContain('The agent answered none of the goals');
  });

  it('names each unexpected failure with its error, and says nothing of them when there is none', () => {
    const rows = [
      rowOf({
        name: 'port bug',
        isAgentCorrect: false,
        isMatcherCorrect: false,
        failure: 'unexpected',
        unexpectedError: 'TypeError: boom',
      }),
    ];

    const withFailure = formatComparisonSummary(summarizeComparison(rows));
    const without = formatComparisonSummary(summarizeComparison(ONE_OF_EACH));

    expect(withFailure).toContain('Unexpected failure on #1 port bug: TypeError: boom');
    expect(without).not.toContain('Unexpected failure');
  });

  it('does not warn about an agent that answered', () => {
    const text = formatComparisonSummary(summarizeComparison(ONE_OF_EACH));

    expect(text).not.toContain('The agent answered none of the goals');
  });

  it("says that fallbacks count as the matcher's answer in the agent's tally, when there are any", () => {
    const rows = [
      rowOf({ name: 'answered', isAgentCorrect: true, isMatcherCorrect: true }),
      rowOf({
        name: 'fell back',
        isAgentCorrect: false,
        isMatcherCorrect: true,
        failure: 'timeout',
      }),
    ];

    const text = formatComparisonSummary(summarizeComparison(rows));

    expect(text).toContain(
      "Expected template found: agent 2 of 2 (1 fallback answer counted as the matcher's), keyword matcher 2 of 2",
    );
  });

  it('reminds the reader that each goal was asked once and the model can answer differently', () => {
    const text = formatComparisonSummary(summarizeComparison(ONE_OF_EACH));

    expect(text).toContain('One call per goal');
  });
});

describe('formatAgentResponse', () => {
  it('shows the answer the service returns with the agent on, source included', async () => {
    const llm = createFakeLlm({ mapping: FULLSTACK_TYPESCRIPT_MAPPING });
    const row = await compareGoal(DEVOPS_CASE, { llm, templates });

    const [heading = '', ...jsonLines] = formatAgentResponse(row).split('\n');

    expect(heading).toBe(
      'Full response for "devops goal that names its tools", as GET /skill-profiles/:id/goal-mapping returns it:',
    );
    const answer: unknown = JSON.parse(jsonLines.join('\n'));
    expect(answer).toEqual({ ...FULLSTACK_TYPESCRIPT_MAPPING, source: 'agent' });
    expect(jsonLines.join('\n')).toContain('"source": "agent"');
  });

  it('shows source fallback and the reason when the agent failed', async () => {
    const llm = createFakeLlm({ failure: 'timeout' });
    const row = await compareGoal(DEVOPS_CASE, { llm, templates });

    const text = formatAgentResponse(row);

    expect(text).toContain('"source": "fallback"');
    expect(text).toContain('"fallbackReason": "timeout"');
  });
});

describe('runGoalComparison', () => {
  const TWO_CASES: readonly GoalComparisonCase[] = [DEVOPS_CASE, OFF_TOPIC_CASE];

  it('asks the model about each goal once, in the order of the cases', async () => {
    const llm = createFakeLlm({ mapping: FULLSTACK_TYPESCRIPT_MAPPING });

    await runGoalComparison(TWO_CASES, { llm, templates });

    expect(llm.goalTexts).toEqual([DEVOPS_CASE.goalText, OFF_TOPIC_CASE.goalText]);
  });

  it('opens with the full response of the first goal, then the goal key, the table and the summary', async () => {
    const llm = createFakeLlm({ mapping: FULLSTACK_TYPESCRIPT_MAPPING });

    const report = await runGoalComparison(TWO_CASES, { llm, templates });

    const positions = [
      report.indexOf('Full response for "devops goal that names its tools"'),
      report.indexOf('Goals\n'),
      report.indexOf('#  kind'),
      report.indexOf('Agent answered itself'),
    ];
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual(positions.toSorted((first, second) => first - second));
  });

  it('shows the full response of the first goal and of no other', async () => {
    const llm = createFakeLlm({ mapping: FULLSTACK_TYPESCRIPT_MAPPING });

    const report = await runGoalComparison(TWO_CASES, { llm, templates });

    expect(report.split('Full response for')).toHaveLength(2);
  });

  it('puts one table row on each goal of GOAL_COMPARISON_CASES', async () => {
    const llm = createFakeLlm({ mapping: NO_TEMPLATE_MAPPING });

    const report = await runGoalComparison(GOAL_COMPARISON_CASES, { llm, templates });

    const tableRows = report
      .split('\n')
      .filter((line) => /^\d+ {2,}(regular|vague|off-topic|injection) /.test(line));
    expect(tableRows).toHaveLength(GOAL_COMPARISON_CASES.length);
  });

  it('has no response to show when there is no goal, and does not fail', async () => {
    const llm = createFakeLlm({ mapping: FULLSTACK_TYPESCRIPT_MAPPING });

    const report = await runGoalComparison([], { llm, templates });

    expect(report).toContain('Agent answered itself: 0 of 0');
    expect(report).not.toContain('Full response for');
    expect(llm.goalTexts).toEqual([]);
  });
});
