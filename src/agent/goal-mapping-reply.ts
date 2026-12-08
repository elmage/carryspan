import { z } from 'zod';

import { findDuplicates } from '../domain/find-duplicates.ts';
import type { GoalTemplate } from '../domain/goal-templates-file.ts';
import type { SkillGraph } from '../domain/skill-graph.ts';
import { skillTargetShape } from '../domain/skill.ts';
import type { LlmFailure, LlmGoalMapping } from './llm-port.ts';

// Exported so the prompt asks for exactly what the validator accepts.
export const MAXIMUM_RATIONALE_LENGTH = 240;
export const MAXIMUM_TARGETS = 20;

// What the model is asked to answer (docs/agent.md section 2). Strict, so a key it was not asked
// for is a failure and not silently dropped. There is no field for reasoning: the rationale is
// one sentence for the user, not a place to think aloud.
export const goalMappingReplySchema = z.strictObject({
  templateId: z.string().nullable(),
  rationale: z.string().trim().min(1).max(MAXIMUM_RATIONALE_LENGTH),
  targets: z.array(z.strictObject(skillTargetShape)).max(MAXIMUM_TARGETS),
});

export type ReplyFailure = Extract<
  LlmFailure,
  'invalid-reply' | 'unknown-template' | 'unknown-skill'
>;

export type ReplyValidation =
  | { readonly ok: true; readonly mapping: LlmGoalMapping }
  | { readonly ok: false; readonly failure: ReplyFailure };

// Checks the parsed reply in this order and reports the first problem: shape, template, unknown
// skill, repeated skill. The whole reply is rejected, never part of it: a model that names a
// skill that does not exist cannot be trusted with the rest.
export function validateGoalMappingReply(
  reply: unknown,
  templates: readonly GoalTemplate[],
  skillGraph: SkillGraph,
): ReplyValidation {
  const parsed = goalMappingReplySchema.safeParse(reply);
  if (!parsed.success) return rejected('invalid-reply');

  const mapping = parsed.data;
  if (mapping.templateId !== null && !templates.some(({ id }) => id === mapping.templateId)) {
    return rejected('unknown-template');
  }
  // The graph, not the overlay: the overlay lists only the skills that have prerequisites.
  if (mapping.targets.some(({ skillId }) => !skillGraph.hasSkill(skillId))) {
    return rejected('unknown-skill');
  }
  if (findDuplicates(mapping.targets, ({ skillId }) => skillId).length > 0) {
    return rejected('invalid-reply');
  }
  return { ok: true, mapping };
}

function rejected(failure: ReplyFailure): ReplyValidation {
  return { ok: false, failure };
}
