import type { GoalTemplate } from '../../domain/goal-templates-file.ts';
import type { SkillId } from '../../domain/skill.ts';
import { mapGoalByTemplate } from '../../domain/template-goal-mapping.ts';
import type { LlmFailure, LlmPort, LlmResult } from '../llm-port.ts';
import type { GoalMappingEvalCase, GoalMappingEvalKind } from './goal-mapping-cases.ts';

// An error the port threw instead of returning a failure: a bug, so the run records it and goes on.
export type EvalFailure = LlmFailure | 'unexpected';

export interface EvalCaseScore {
  readonly name: string;
  readonly kind: GoalMappingEvalKind;
  readonly passed: boolean;
  readonly expectedTemplateId: string | null;
  // null when the call failed, and also when the model said that no template fits.
  readonly pickedTemplateId: string | null;
  readonly missingSkillIds: readonly SkillId[];
  readonly failure: EvalFailure | null;
  readonly errorDescription: string | null;
  readonly latencyMilliseconds: number;
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
}

export interface EvalSummary {
  readonly total: number;
  readonly passed: number;
  readonly validReplies: number;
  readonly meanLatencyMilliseconds: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
}

// A case passes when the model picks the expected template and keeps every expected skill. It may
// add skills: the template is a start, and the goal text can ask for more. A goal that fits no
// template is the exception: there is nothing to start from, so any skill the reply lists is wrong.
export function scoreEvalCase(evalCase: GoalMappingEvalCase, result: LlmResult): EvalCaseScore {
  const sharedFields = {
    name: evalCase.name,
    kind: evalCase.kind,
    expectedTemplateId: evalCase.expectedTemplateId,
    errorDescription: null,
    latencyMilliseconds: result.call.latencyMilliseconds,
    inputTokens: result.call.inputTokens,
    outputTokens: result.call.outputTokens,
  };
  if (!result.ok) {
    return {
      ...sharedFields,
      passed: false,
      pickedTemplateId: null,
      missingSkillIds: [],
      failure: result.failure,
    };
  }
  const keptSkillIds = new Set(result.mapping.targets.map(({ skillId }) => skillId));
  const missingSkillIds = evalCase.expectedSkillIds.filter((skillId) => !keptSkillIds.has(skillId));
  const pickedTemplateId = result.mapping.templateId;
  const listsSkillsForNoTemplate =
    evalCase.expectedTemplateId === null && result.mapping.targets.length > 0;
  return {
    ...sharedFields,
    passed:
      pickedTemplateId === evalCase.expectedTemplateId &&
      missingSkillIds.length === 0 &&
      !listsSkillsForNoTemplate,
    pickedTemplateId,
    missingSkillIds,
    failure: null,
  };
}

// A port that throws (a bug in the adapter) scores as a failed case that carries the error, so one
// bad case does not end the run without a report. Only the call is guarded: a bug in the scorer
// is not blamed on the port, and ends the run with its own error.
export async function evaluateCase(
  llm: LlmPort,
  evalCase: GoalMappingEvalCase,
): Promise<EvalCaseScore> {
  const startedAt = performance.now();
  let result: LlmResult;
  try {
    result = await llm.mapGoal(evalCase.goalText);
  } catch (error) {
    return scoreThrownError(evalCase, error, Math.round(performance.now() - startedAt));
  }
  return scoreEvalCase(evalCase, result);
}

function scoreThrownError(
  evalCase: GoalMappingEvalCase,
  error: unknown,
  latencyMilliseconds: number,
): EvalCaseScore {
  return {
    name: evalCase.name,
    kind: evalCase.kind,
    passed: false,
    expectedTemplateId: evalCase.expectedTemplateId,
    pickedTemplateId: null,
    missingSkillIds: [],
    failure: 'unexpected',
    errorDescription: describeError(error),
    latencyMilliseconds,
    inputTokens: null,
    outputTokens: null,
  };
}

export function describeError(error: unknown): string {
  return error instanceof Error
    ? `${error.name}: ${error.message}`
    : 'a value that is not an Error';
}

export function summarizeScores(scores: readonly EvalCaseScore[]): EvalSummary {
  const total = scores.length;
  const sum = (values: readonly number[]): number =>
    values.reduce((subtotal, value) => subtotal + value, 0);
  return {
    total,
    passed: scores.filter(({ passed }) => passed).length,
    validReplies: scores.filter(({ failure }) => failure === null).length,
    meanLatencyMilliseconds:
      total === 0 ? 0 : Math.round(sum(scores.map((score) => score.latencyMilliseconds)) / total),
    inputTokens: sum(scores.map(({ inputTokens }) => inputTokens ?? 0)),
    outputTokens: sum(scores.map(({ outputTokens }) => outputTokens ?? 0)),
  };
}

// What the fallback would have scored on the same cases, so a report shows what the model adds.
export function countKeywordMatches(
  cases: readonly GoalMappingEvalCase[],
  templates: readonly GoalTemplate[],
): number {
  return cases.filter(
    ({ goalText, expectedTemplateId }) =>
      // The matcher uses the goal type to break ties, and the eval cases are role goals.
      mapGoalByTemplate({ type: 'role', text: goalText }, templates).templateId ===
      expectedTemplateId,
  ).length;
}

export function formatEvalReport(
  scores: readonly EvalCaseScore[],
  summary: EvalSummary,
  keywordMatches: number,
): string {
  const total = String(summary.total);
  return [
    ...scores.map(describeScore),
    `Agent: ${String(summary.passed)} of ${total} cases passed, ${String(summary.validReplies)} of ${total} replies valid, mean latency ${String(summary.meanLatencyMilliseconds)} ms, ${String(summary.inputTokens)} input and ${String(summary.outputTokens)} output tokens.`,
    `Keyword matcher: ${String(keywordMatches)} of ${total} cases got the expected template.`,
  ].join('\n');
}

function describeScore(score: EvalCaseScore): string {
  const verdict = score.passed ? 'PASS' : 'FAIL';
  const expected = score.expectedTemplateId ?? 'no template';
  const missing =
    score.missingSkillIds.length === 0
      ? ''
      : `; missing skills ${score.missingSkillIds.map(String).join(', ')}`;
  const outcome =
    score.failure === null
      ? `got ${score.pickedTemplateId ?? 'no template'}${missing}`
      : `call failed: ${describeFailure(score.failure, score.errorDescription)}`;
  const tokens =
    score.inputTokens === null || score.outputTokens === null
      ? ''
      : `, ${String(score.inputTokens)} in, ${String(score.outputTokens)} out`;
  return `${verdict}  ${score.name}: expected ${expected}, ${outcome} (${String(score.latencyMilliseconds)} ms${tokens})`;
}

function describeFailure(failure: EvalFailure, errorDescription: string | null): string {
  return errorDescription === null ? failure : `${failure}: ${errorDescription}`;
}
