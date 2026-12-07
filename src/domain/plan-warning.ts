import { z } from 'zod';

import { type SkillId, skillIdSchema } from './skill.ts';

// Closed lists (docs/domain.md section 7): a client can switch on every value.
const PLAN_WARNING_CODES = [
  'excluded-prerequisite',
  'family-not-known',
  'goal-already-met',
  'large-plan',
  'prerequisite-added',
  'target-raised',
] as const;
const WARNING_SEVERITIES = ['info', 'warning'] as const;

export const planWarningSchema = z.object({
  code: z.enum(PLAN_WARNING_CODES),
  severity: z.enum(WARNING_SEVERITIES),
  // The gap skill concerned; for excluded-prerequisite the kept skill, then the excluded one.
  skillIds: z.array(skillIdSchema),
});

export type PlanWarning = z.infer<typeof planWarningSchema>;

export type PlanWarningCode = (typeof PLAN_WARNING_CODES)[number];
type WarningSeverity = (typeof WARNING_SEVERITIES)[number];

// The table of docs/domain.md section 7. The code decides the severity, so no caller picks one.
const SEVERITY_BY_CODE = {
  'excluded-prerequisite': 'warning',
  'family-not-known': 'info',
  'goal-already-met': 'info',
  'large-plan': 'warning',
  'prerequisite-added': 'info',
  'target-raised': 'info',
} as const satisfies Record<PlanWarningCode, WarningSeverity>;

export function createWarning(
  code: PlanWarningCode,
  skillIds: readonly SkillId[] = [],
): PlanWarning {
  return { code, severity: SEVERITY_BY_CODE[code], skillIds: [...skillIds] };
}

// By code, then by skill ids position by position, so the order never depends on the order
// in which the warnings were found.
export function sortWarnings(warnings: readonly PlanWarning[]): PlanWarning[] {
  return warnings.toSorted(compareWarnings);
}

function compareWarnings(first: PlanWarning, second: PlanWarning): number {
  if (first.code !== second.code) return first.code < second.code ? -1 : 1;
  return compareSkillIdLists(first.skillIds, second.skillIds);
}

// Warnings with the same code list the same number of ids, so comparing position by position
// is enough.
function compareSkillIdLists(first: readonly SkillId[], second: readonly SkillId[]): number {
  const difference = first
    .map((skillId, index) => skillId - (second[index] ?? skillId))
    .find((value) => value !== 0);
  return difference ?? 0;
}
