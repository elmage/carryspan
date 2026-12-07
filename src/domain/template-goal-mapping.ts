import { z } from 'zod';

import { type GoalTemplate, compareTemplateIds } from './goal-templates-file.ts';
import { normalizeText } from './normalize-text.ts';
import type { SkillProfile } from './skill-profile.ts';
import { skillTargetShape } from './skill.ts';

// The no-LLM goal mapping (docs/domain.md section 6): the targets of the template the goal text
// matches best, or none, so the user enters them by hand.
export const goalMappingSchema = z.object({
  templateId: z.string().nullable(),
  targets: z.array(z.object(skillTargetShape)),
});

export type GoalMapping = z.infer<typeof goalMappingSchema>;

type Goal = SkillProfile['goal'];

interface Candidate {
  readonly template: GoalTemplate;
  readonly score: number;
}

export function mapGoalByTemplate(goal: Goal, templates: readonly GoalTemplate[]): GoalMapping {
  // Padded with a space on each side, so a keyword is found only as whole words.
  const paddedText = ` ${normalizeText(goal.text)} `;
  const [best] = templates
    .map((template) => ({ template, score: scoreTemplate(template, paddedText) }))
    .filter(({ score }) => score > 0)
    .toSorted((first, second) => compareCandidates(first, second, goal.type));
  return best === undefined
    ? { templateId: null, targets: [] }
    : { templateId: best.template.id, targets: best.template.targets };
}

function scoreTemplate(template: GoalTemplate, paddedText: string): number {
  return template.keywords.filter((keyword) => paddedText.includes(` ${normalizeText(keyword)} `))
    .length;
}

function compareCandidates(first: Candidate, second: Candidate, goalType: Goal['type']): number {
  if (first.score !== second.score) return second.score - first.score;
  const typeDifference =
    Number(second.template.type === goalType) - Number(first.template.type === goalType);
  if (typeDifference !== 0) return typeDifference;
  return compareTemplateIds(first.template, second.template);
}
