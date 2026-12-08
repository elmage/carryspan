import type { FallbackReason } from '../../domain/fallback-reasons.ts';
import type { GoalTemplate } from '../../domain/goal-templates-file.ts';
import type { SkillProfile } from '../../domain/skill-profile.ts';
import type { CircuitBreaker } from '../circuit-breaker.ts';
import type { FailureOutcome } from '../failure-policy.ts';
import type { LlmPort } from '../llm-port.ts';
import { type AgentLog, type GoalMappingAnswer, type LogOutcome, mapGoal } from '../map-goal.ts';
import type { GoalComparisonCase } from './goal-comparison-cases.ts';
import { describeError } from './score-goal-mapping-eval.ts';

// What one side of the comparison says about one goal.
export interface ComparedAnswer {
  readonly templateId: string | null;
  readonly source: 'agent' | 'fallback';
  // null when the agent answered.
  readonly fallbackReason: FallbackReason | null;
  // The template is the expected one; no template is correct when none was expected.
  readonly isCorrect: boolean;
}

export interface ComparisonRow {
  readonly evalCase: GoalComparisonCase;
  readonly agent: ComparedAnswer;
  readonly matcher: ComparedAnswer;
  // What the service would answer with the agent on, whole: rationale and targets included.
  readonly agentAnswer: GoalMappingAnswer;
  // The exact reason the agent's call failed, which `fallbackReason` is too coarse to say; null
  // when the agent answered.
  readonly failureOutcome: FailureOutcome | null;
  // `Name: message` of the error a port threw, which only an `unexpected` failure has: it is a bug,
  // and the one failure that needs a person to look. docs/agent.md section 5 keeps model text out of
  // that error.
  readonly unexpectedErrorDescription: string | null;
}

export interface GoalComparisonDependencies {
  readonly llm: LlmPort;
  readonly templates: readonly GoalTemplate[];
}

// A breaker that never opens: after a run of failures a real one would stop calling the model, and
// the comparison would show the keyword answer for goals the agent never saw (docs/agent.md
// section 4).
const BREAKER_THAT_NEVER_OPENS: CircuitBreaker = {
  isOpen: () => false,
  recordSuccess: () => undefined,
  recordFailure: () => undefined,
};

const SILENT_LOG: AgentLog = { info: () => undefined, warn: () => undefined };

// The goals of the comparison are role goals, as in the other evals: the keyword matcher breaks a
// tie by the goal type.
const COMPARISON_GOAL_TYPE: SkillProfile['goal']['type'] = 'role';

function isFailureOutcome(outcome: LogOutcome): outcome is FailureOutcome {
  return outcome !== 'success' && outcome !== 'circuit-open';
}

interface RecordedFailure {
  readonly failureOutcome: FailureOutcome | null;
  readonly unexpectedErrorDescription: string | null;
}

// The answer holds only the coarse `fallbackReason`. The exact failure, and the error of a port that
// threw, are in the one warn line that mapGoal writes, and only there.
function createFailureRecorder(): {
  readonly log: AgentLog;
  readonly read: () => RecordedFailure;
} {
  let recorded: RecordedFailure = { failureOutcome: null, unexpectedErrorDescription: null };
  return {
    log: {
      info: () => undefined,
      warn: ({ outcome, err }) => {
        if (!isFailureOutcome(outcome)) return;
        recorded = {
          failureOutcome: outcome,
          unexpectedErrorDescription: outcome === 'unexpected' ? describeError(err) : null,
        };
      },
    },
    read: () => recorded,
  };
}

function toComparedAnswer(
  answer: GoalMappingAnswer,
  expectedTemplateId: string | null,
): ComparedAnswer {
  return {
    templateId: answer.templateId,
    source: answer.source,
    fallbackReason: answer.source === 'fallback' ? answer.fallbackReason : null,
    isCorrect: answer.templateId === expectedTemplateId,
  };
}

// Runs one goal through the path the service takes with the agent on, and through the path it takes
// without a key, which is the keyword matcher alone. An agent that fails shows the matcher's
// answer and the reason, as a user would see it.
export async function compareGoal(
  evalCase: GoalComparisonCase,
  { llm, templates }: GoalComparisonDependencies,
): Promise<ComparisonRow> {
  const goal: SkillProfile['goal'] = { type: COMPARISON_GOAL_TYPE, text: evalCase.goalText };
  const agentRecorder = createFailureRecorder();
  const agentAnswer = await mapGoal(
    goal,
    { agent: { llm, breaker: BREAKER_THAT_NEVER_OPENS }, templates },
    agentRecorder.log,
  );
  const matcherAnswer = await mapGoal(goal, { agent: null, templates }, SILENT_LOG);
  return {
    evalCase,
    agent: toComparedAnswer(agentAnswer, evalCase.expectedTemplateId),
    matcher: toComparedAnswer(matcherAnswer, evalCase.expectedTemplateId),
    agentAnswer,
    ...agentRecorder.read(),
  };
}

export interface NumberedGoal {
  // Counted from 1, as the table shows it.
  readonly number: number;
  readonly name: string;
}

export interface UnexpectedFailure extends NumberedGoal {
  readonly description: string;
}

export interface ComparisonSummary {
  readonly total: number;
  readonly agentCorrect: number;
  readonly matcherCorrect: number;
  readonly agentWorse: readonly NumberedGoal[];
  readonly agentBetter: readonly NumberedGoal[];
  readonly bothCorrect: number;
  readonly bothWrong: number;
  readonly agentAnswered: number;
  // Why the agent fell back, most frequent first.
  readonly fallbackOutcomes: readonly {
    readonly outcome: FailureOutcome;
    readonly count: number;
  }[];
  readonly unexpectedFailures: readonly UnexpectedFailure[];
}

function countFailureOutcomes(
  rows: readonly ComparisonRow[],
): ComparisonSummary['fallbackOutcomes'] {
  const counts = new Map<FailureOutcome, number>();
  for (const { failureOutcome } of rows) {
    if (failureOutcome !== null) counts.set(failureOutcome, (counts.get(failureOutcome) ?? 0) + 1);
  }
  return [...counts]
    .map(([outcome, count]) => ({ outcome, count }))
    .toSorted(
      (first, second) => second.count - first.count || first.outcome.localeCompare(second.outcome),
    );
}

// The table, the key and the summary all name a goal by this number, so it has one definition.
function numberOfRow(index: number): number {
  return index + 1;
}

export function summarizeComparison(rows: readonly ComparisonRow[]): ComparisonSummary {
  const numberedRows = rows.map((row, index) => ({
    row,
    goal: { number: numberOfRow(index), name: row.evalCase.name },
  }));
  return {
    total: rows.length,
    agentCorrect: rows.filter(({ agent }) => agent.isCorrect).length,
    matcherCorrect: rows.filter(({ matcher }) => matcher.isCorrect).length,
    agentWorse: numberedRows
      .filter(({ row }) => row.matcher.isCorrect && !row.agent.isCorrect)
      .map(({ goal }) => goal),
    agentBetter: numberedRows
      .filter(({ row }) => row.agent.isCorrect && !row.matcher.isCorrect)
      .map(({ goal }) => goal),
    bothCorrect: rows.filter(({ agent, matcher }) => agent.isCorrect && matcher.isCorrect).length,
    bothWrong: rows.filter(({ agent, matcher }) => !agent.isCorrect && !matcher.isCorrect).length,
    agentAnswered: rows.filter(({ agent }) => agent.source === 'agent').length,
    fallbackOutcomes: countFailureOutcomes(rows),
    unexpectedFailures: numberedRows.flatMap(({ row, goal }) =>
      row.unexpectedErrorDescription === null
        ? []
        : [{ ...goal, description: row.unexpectedErrorDescription }],
    ),
  };
}

const NO_TEMPLATE_TEXT = 'none';
const NO_GOALS_TEXT = 'none';
const NOT_APPLICABLE_TEXT = '-';
const CORRECT_MARK = '✓';
const WRONG_MARK = '✗';
const COUNT_SIGN = '×';
const COLUMN_GAP = '  ';
const TABLE_HEADER: readonly string[] = [
  '#',
  'kind',
  'expected',
  'agent: template',
  'source',
  'fallbackReason',
  'matcher: template',
  'source',
  'fallbackReason',
];
const NO_COMPARISON_WARNING =
  'The agent answered none of the goals: every agent cell is the keyword answer, so the two ' +
  'sides cannot be compared. The fallbackReason column says why.';
const SAMPLE_NOTE = 'One call per goal: the model can answer differently on the next run.';

// The goal texts are not in the table, which would be too wide: they are listed under their number,
// with the label that the summary uses to name the goal.
export function formatGoalKey(rows: readonly ComparisonRow[]): string {
  const numberWidth = String(rows.length).length;
  return [
    'Goals',
    ...rows.map(({ evalCase }, index) => {
      const number = String(numberOfRow(index)).padStart(numberWidth);
      return `${number}  ${evalCase.name}: ${evalCase.goalText}`;
    }),
  ].join('\n');
}

function describeTemplate({ templateId, isCorrect }: ComparedAnswer): string {
  return `${templateId ?? NO_TEMPLATE_TEXT} ${isCorrect ? CORRECT_MARK : WRONG_MARK}`;
}

// The fallbackReason is coarser than the failure behind it (`unavailable` stands for a refused key
// as well as for an overloaded API), so the failure goes in brackets when it says more.
function describeFallbackReason(
  { fallbackReason }: ComparedAnswer,
  failureOutcome: FailureOutcome | null,
): string {
  if (fallbackReason === null) return NOT_APPLICABLE_TEXT;
  const isFailureFiner = failureOutcome !== null && failureOutcome !== fallbackReason;
  return isFailureFiner ? `${fallbackReason} (${failureOutcome})` : fallbackReason;
}

function cellsOfRow(row: ComparisonRow, index: number): readonly string[] {
  const { evalCase, agent, matcher, failureOutcome } = row;
  return [
    String(numberOfRow(index)),
    evalCase.kind,
    evalCase.expectedTemplateId ?? NO_TEMPLATE_TEXT,
    describeTemplate(agent),
    agent.source,
    describeFallbackReason(agent, failureOutcome),
    describeTemplate(matcher),
    matcher.source,
    describeFallbackReason(matcher, null),
  ];
}

export function formatComparisonTable(rows: readonly ComparisonRow[]): string {
  const lines = [TABLE_HEADER, ...rows.map(cellsOfRow)];
  const widths = TABLE_HEADER.map((_cell, column) =>
    Math.max(...lines.map((cells) => (cells[column] ?? '').length)),
  );
  return lines
    .map((cells) =>
      cells
        .map((cell, column) => cell.padEnd(widths[column] ?? 0))
        .join(COLUMN_GAP)
        .trimEnd(),
    )
    .join('\n');
}

function listGoals(goals: readonly NumberedGoal[]): string {
  if (goals.length === 0) return NO_GOALS_TEXT;
  return goals.map(({ number, name }) => `#${String(number)} ${name}`).join('; ');
}

function describeAgentAnswers(summary: ComparisonSummary): string {
  const answered = `Agent answered itself: ${String(summary.agentAnswered)} of ${String(summary.total)}`;
  const fellBack = summary.total - summary.agentAnswered;
  if (fellBack === 0) return answered;
  const outcomes = summary.fallbackOutcomes
    .map(({ outcome, count }) => `${outcome} ${COUNT_SIGN}${String(count)}`)
    .join(', ');
  return `${answered}; fell back on ${String(fellBack)} (${outcomes})`;
}

// Says "worse" and "better" in so many words: the point of the report is to see where the model is
// not worth its call.
export function formatComparisonSummary(summary: ComparisonSummary): string {
  const total = String(summary.total);
  const fallbackCount = summary.total - summary.agentAnswered;
  const isAgentSilent = summary.total > 0 && summary.agentAnswered === 0;
  // A goal the agent fell back on shows the matcher's answer, so the agent's tally includes it.
  const fallbackNote =
    fallbackCount === 0
      ? ''
      : ` (${String(fallbackCount)} fallback ${fallbackCount === 1 ? 'answer' : 'answers'} counted as the matcher's)`;
  return [
    ...(isAgentSilent ? [NO_COMPARISON_WARNING] : []),
    describeAgentAnswers(summary),
    ...summary.unexpectedFailures.map(
      ({ number, name, description }) =>
        `Unexpected failure on #${String(number)} ${name}: ${description}`,
    ),
    `Expected template found: agent ${String(summary.agentCorrect)} of ${total}${fallbackNote}, keyword matcher ${String(summary.matcherCorrect)} of ${total}`,
    `Agent worse than the matcher (${String(summary.agentWorse.length)}): ${listGoals(summary.agentWorse)}`,
    `Agent better than the matcher (${String(summary.agentBetter.length)}): ${listGoals(summary.agentBetter)}`,
    `Same result (${String(summary.bothCorrect + summary.bothWrong)}): both right on ${String(summary.bothCorrect)}, both wrong on ${String(summary.bothWrong)}`,
    SAMPLE_NOTE,
  ].join('\n');
}

export function formatAgentResponse({ evalCase, agentAnswer }: ComparisonRow): string {
  return [
    `Full response for "${evalCase.name}", as GET /skill-profiles/:id/goal-mapping returns it:`,
    JSON.stringify(agentAnswer, null, 2),
  ].join('\n');
}

// One goal at a time, so a burst of calls cannot cause a rate limit that the table would then blame
// on the agent.
export async function runGoalComparison(
  cases: readonly GoalComparisonCase[],
  dependencies: GoalComparisonDependencies,
): Promise<string> {
  const rows: ComparisonRow[] = [];
  for (const evalCase of cases) {
    rows.push(await compareGoal(evalCase, dependencies));
  }
  const [firstRow] = rows;
  return [
    ...(firstRow === undefined ? [] : [formatAgentResponse(firstRow)]),
    formatGoalKey(rows),
    formatComparisonTable(rows),
    formatComparisonSummary(summarizeComparison(rows)),
  ].join('\n\n');
}
