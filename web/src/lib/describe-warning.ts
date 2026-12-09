import type { PlanWarning, PlanWarningCode } from '../../../src/domain/plan-warning.ts';

export interface WarningView {
  readonly severity: PlanWarning['severity'];
  // Text next to the sentence, so the severity never depends on colour alone.
  readonly label: 'Note' | 'Warning';
  readonly text: string;
}

type NameOf = (skillId: number) => string;
type Describe = (skillNames: readonly [first: string, second: string]) => string;

const LABEL_BY_SEVERITY = {
  info: 'Note',
  warning: 'Warning',
} as const satisfies Record<PlanWarning['severity'], WarningView['label']>;

const MISSING_SKILL_NAME = 'a skill';

// Typed by code, so a warning code the API adds fails typecheck here instead of showing a blank.
// The skills come in the order docs/domain.md section 7 gives: for excluded-prerequisite, the
// kept skill first and the excluded one second.
const DESCRIBE_BY_CODE = {
  'prerequisite-added': ([skill]) =>
    `${skill} was added: a skill you are targeting needs it first.`,
  'target-raised': ([skill]) =>
    `${skill} is planned above the level you chose, because a skill you are targeting needs it.`,
  'excluded-prerequisite': ([kept, excluded]) =>
    `${kept} normally needs ${excluded} first, but you excluded it, so the plan leaves it out.`,
  'family-not-known': ([skill]) =>
    `You have no level yet in the wider family of ${skill}. Learning that first usually helps.`,
  'large-plan': () => 'This plan is large. Fewer targets would shorten it.',
  'goal-already-met': () =>
    'Your profile already meets every target, so there is nothing left to learn for this goal.',
} as const satisfies Record<PlanWarningCode, Describe>;

export function describeWarning(warning: PlanWarning, nameOf: NameOf): WarningView {
  const [first = MISSING_SKILL_NAME, second = MISSING_SKILL_NAME] = warning.skillIds.map(nameOf);
  return {
    severity: warning.severity,
    label: LABEL_BY_SEVERITY[warning.severity],
    text: DESCRIBE_BY_CODE[warning.code]([first, second]),
  };
}
