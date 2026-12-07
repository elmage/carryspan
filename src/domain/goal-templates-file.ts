import { z } from 'zod';

import { describeZodIssues } from './describe-zod-issues.ts';
import { InvalidGoalTemplatesError } from './errors.ts';
import { normalizeText } from './normalize-text.ts';
import { goalTypeSchema } from './skill-profile.ts';
import { type SkillId, skillTargetShape } from './skill.ts';

const KEBAB_CASE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// Strict on purpose, like the overlay: the file is ours, so a mistyped key must stop start-up
// instead of silently dropping a keyword or a target.
const goalTemplateSchema = z.strictObject({
  id: z.string().regex(KEBAB_CASE),
  name: z.string().trim().min(1),
  type: goalTypeSchema,
  keywords: z.array(z.string()).min(1),
  targets: z.array(z.strictObject(skillTargetShape)).min(1),
});

export type GoalTemplate = z.infer<typeof goalTemplateSchema>;

const goalTemplatesFileSchema = z.strictObject({
  version: z.literal(1),
  templates: z.array(goalTemplateSchema).min(1),
});

// Validates the parsed content of data/goal-templates.json against the ids that exist in the
// graph. If the shape is wrong, only the shape problems are reported: the other checks need a
// well-formed file. Once the shape is valid it reports every other problem, grouped by kind.
// The templates come back ascending by id, so the result never depends on the file order.
export function parseGoalTemplatesFile(
  input: unknown,
  knownIds: ReadonlySet<SkillId>,
): readonly GoalTemplate[] {
  const result = goalTemplatesFileSchema.safeParse(input);
  if (!result.success) {
    throw new InvalidGoalTemplatesError(describeZodIssues('goalTemplates', result.error));
  }

  const { templates } = result.data;
  const issues = [
    ...unknownSkillIssues(templates, knownIds),
    ...duplicateTemplateIssues(templates),
    ...duplicateTargetIssues(templates),
    ...emptyKeywordIssues(templates),
    ...duplicateKeywordIssues(templates),
  ];
  if (issues.length > 0) throw new InvalidGoalTemplatesError(issues);

  return templates.toSorted(compareTemplateIds);
}

function unknownSkillIssues(
  templates: readonly GoalTemplate[],
  knownIds: ReadonlySet<SkillId>,
): readonly string[] {
  return templates.flatMap(({ targets }, templateIndex) =>
    targets
      .map(({ skillId }, targetIndex) => ({ skillId, targetIndex }))
      .filter(({ skillId }) => !knownIds.has(skillId))
      .map(
        ({ skillId, targetIndex }) =>
          `goalTemplates.templates[${String(templateIndex)}].targets[${String(targetIndex)}].skillId ` +
          `names skill ${String(skillId)}, which is not in skills.json`,
      ),
  );
}

function duplicateTemplateIssues(templates: readonly GoalTemplate[]): readonly string[] {
  return [...Map.groupBy(templates, ({ id }) => id)]
    .filter(([, group]) => group.length > 1)
    .map(([id]) => `template ${id} has more than one entry`);
}

function duplicateTargetIssues(templates: readonly GoalTemplate[]): readonly string[] {
  return templates.flatMap(({ id, targets }) =>
    [...Map.groupBy(targets, ({ skillId }) => skillId)]
      .filter(([, group]) => group.length > 1)
      .map(([skillId]) => `template ${id} targets skill ${String(skillId)} more than once`),
  );
}

// A keyword with nothing left once normalized would match nothing, or everything.
function emptyKeywordIssues(templates: readonly GoalTemplate[]): readonly string[] {
  return templates.flatMap(({ id, keywords }) =>
    keywords
      .filter((keyword) => normalizeText(keyword) === '')
      .map(
        (keyword) =>
          `template ${id} has a keyword with no letters or digits: ${JSON.stringify(keyword)}`,
      ),
  );
}

// "Node.js" and "node js" are one keyword to the matcher, so listing both is a mistake.
function duplicateKeywordIssues(templates: readonly GoalTemplate[]): readonly string[] {
  return templates.flatMap(({ id, keywords }) =>
    [
      ...Map.groupBy(
        keywords.map(normalizeText).filter((keyword) => keyword !== ''),
        (word) => word,
      ),
    ]
      .filter(([, group]) => group.length > 1)
      .map(
        ([keyword]) => `template ${id} lists the keyword ${JSON.stringify(keyword)} more than once`,
      ),
  );
}

// By code unit, so the order never depends on the locale of the machine.
export function compareTemplateIds(
  first: Pick<GoalTemplate, 'id'>,
  second: Pick<GoalTemplate, 'id'>,
): number {
  if (first.id === second.id) return 0;
  return first.id < second.id ? -1 : 1;
}
