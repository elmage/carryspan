import { z } from 'zod';

import { describeZodIssues } from './describe-zod-issues.ts';
import { InvalidSkillGraphError } from './errors.ts';
import { findCycle } from './find-cycle.ts';
import { type Skill, type SkillId, skillIdSchema } from './skill.ts';

// Keys the schema does not name are dropped: the file belongs to the kit and may grow fields
// this service has no use for. An empty list means a truncated or wrong file, not an empty
// taxonomy, so it is rejected.
const skillsFileSchema = z
  .array(
    z.object({
      id: skillIdSchema,
      name: z.string().min(1),
      parent_id: skillIdSchema.nullable(),
    }),
  )
  .min(1);

// Validates the parsed content of data/skills.json. If any row has the wrong shape, only the
// shape problems are reported: the graph checks need well-formed rows. Once the shape is valid
// it reports all duplicate ids and missing parents plus the first parent cycle, grouped by
// kind and in file order within a kind, so a broken file is mostly fixed in one pass.
export function parseSkillsFile(input: unknown): readonly Skill[] {
  const result = skillsFileSchema.safeParse(input);
  if (!result.success) {
    throw new InvalidSkillGraphError(describeZodIssues('skills', result.error));
  }

  const skills = result.data.map(({ id, name, parent_id: parentId }): Skill => ({
    id,
    name,
    parentId,
  }));
  const issues = [
    ...duplicateIdIssues(skills),
    ...missingParentIssues(skills),
    ...parentCycleIssues(skills),
  ];
  if (issues.length > 0) throw new InvalidSkillGraphError(issues);

  return skills;
}

function duplicateIdIssues(skills: readonly Skill[]): readonly string[] {
  return [...Map.groupBy(skills, ({ id }) => id)]
    .filter(([, group]) => group.length > 1)
    .map(
      ([id, group]) =>
        `duplicate skill id ${String(id)} (${group.map(({ name }) => name).join(', ')})`,
    );
}

function missingParentIssues(skills: readonly Skill[]): readonly string[] {
  const knownIds = new Set(skills.map(({ id }) => id));
  return skills.flatMap(({ id, name, parentId }) =>
    parentId === null || knownIds.has(parentId)
      ? []
      : [
          `skill ${String(id)} (${name}) names parent ${String(parentId)}, which is not in the file`,
        ],
  );
}

// A parent link is one edge per skill, so a cycle is a loop of parents. A parent that is not
// in the file ends the walk there; missingParentIssues reports it. With a duplicate id the
// link of the last entry that has a parent is used: the duplicate is reported anyway, so a
// cycle line next to it may be incomplete. Only the first cycle is named.
function parentCycleIssues(skills: readonly Skill[]): readonly string[] {
  const parentLinks = new Map<SkillId, readonly SkillId[]>(
    skills.flatMap(({ id, parentId }): [SkillId, readonly SkillId[]][] =>
      parentId === null ? [] : [[id, [parentId]]],
    ),
  );
  const cycle = findCycle(parentLinks);
  return cycle === undefined ? [] : [`parent cycle: ${cycle.join(' -> ')}`];
}
