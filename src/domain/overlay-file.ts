import { z } from 'zod';

import { describeZodIssues } from './describe-zod-issues.ts';
import { InvalidOverlayError } from './errors.ts';
import { findCycle } from './find-cycle.ts';
import { levelSchema } from './levels.ts';
import { type Prerequisite, type SkillId, skillIdSchema } from './skill.ts';

// Strict on purpose: this file is hand-written by us, so a typo such as `minimunLevel` must
// stop start-up instead of silently dropping the requirement it was meant to set. An entry
// with no requirements is rejected too: it can only be a mistake.
const overlayFileSchema = z.strictObject({
  version: z.literal(1),
  prerequisites: z.array(
    z.strictObject({
      skillId: skillIdSchema,
      requires: z
        .array(z.strictObject({ skillId: skillIdSchema, minimumLevel: levelSchema }))
        .min(1),
    }),
  ),
});

type OverlayEntry = z.infer<typeof overlayFileSchema>['prerequisites'][number];

// Validates the parsed content of data/skill-overlay.json against the ids that exist in the
// graph. If the shape is wrong, only the shape problems are reported: the other checks need a
// well-formed file. Once the shape is valid it reports all unknown skills, self-requirements,
// duplicates and the first cycle, grouped by kind. The result maps a skill to what it needs,
// ascending by required skill id.
export function parseOverlayFile(
  input: unknown,
  knownIds: ReadonlySet<SkillId>,
): ReadonlyMap<SkillId, readonly Prerequisite[]> {
  const result = overlayFileSchema.safeParse(input);
  if (!result.success) {
    throw new InvalidOverlayError(describeZodIssues('overlay', result.error));
  }

  const entries = result.data.prerequisites;
  const issues = [
    ...unknownSkillIssues(entries, knownIds),
    ...selfRequirementIssues(entries),
    ...duplicateEntryIssues(entries),
    ...duplicateRequirementIssues(entries),
    ...prerequisiteCycleIssues(entries),
  ];
  if (issues.length > 0) throw new InvalidOverlayError(issues);

  return new Map(
    entries.map(({ skillId, requires }) => [
      skillId,
      requires.toSorted((first, second) => first.skillId - second.skillId),
    ]),
  );
}

function unknownSkillIssues(
  entries: readonly OverlayEntry[],
  knownIds: ReadonlySet<SkillId>,
): readonly string[] {
  // Every id the file mentions, with where it sits, in file order: an entry, then its requirements.
  const mentions = entries.flatMap(({ skillId, requires }, entryIndex) => {
    const entryPath = `overlay.prerequisites[${String(entryIndex)}]`;
    return [
      { path: `${entryPath}.skillId`, skillId },
      ...requires.map((requirement, requirementIndex) => ({
        path: `${entryPath}.requires[${String(requirementIndex)}].skillId`,
        skillId: requirement.skillId,
      })),
    ];
  });
  return mentions
    .filter(({ skillId }) => !knownIds.has(skillId))
    .map(
      ({ path, skillId }) => `${path} names skill ${String(skillId)}, which is not in skills.json`,
    );
}

function selfRequirementIssues(entries: readonly OverlayEntry[]): readonly string[] {
  return entries.flatMap(({ skillId, requires }) =>
    requires.some((requirement) => requirement.skillId === skillId)
      ? [`skill ${String(skillId)} requires itself`]
      : [],
  );
}

function duplicateEntryIssues(entries: readonly OverlayEntry[]): readonly string[] {
  return [...Map.groupBy(entries, ({ skillId }) => skillId)]
    .filter(([, group]) => group.length > 1)
    .map(([skillId]) => `skill ${String(skillId)} has more than one entry`);
}

function duplicateRequirementIssues(entries: readonly OverlayEntry[]): readonly string[] {
  return entries.flatMap(({ skillId, requires }) =>
    [...Map.groupBy(requires, (requirement) => requirement.skillId)]
      .filter(([, group]) => group.length > 1)
      .map(
        ([requiredId]) =>
          `skill ${String(skillId)} requires skill ${String(requiredId)} more than once`,
      ),
  );
}

// A skill that requires itself is reported on its own above, so that edge is left out of
// the cycle search. Entries for the same skill are merged, so a duplicate entry cannot hide
// an edge. A requirement on a skill that is not in skills.json ends the walk there and is reported
// above. Only the first cycle is named.
function prerequisiteCycleIssues(entries: readonly OverlayEntry[]): readonly string[] {
  const successors = new Map<SkillId, readonly SkillId[]>(
    [...Map.groupBy(entries, ({ skillId }) => skillId)].map(([skillId, group]) => [
      skillId,
      group
        .flatMap(({ requires }) => requires.map((requirement) => requirement.skillId))
        .filter((requiredId) => requiredId !== skillId),
    ]),
  );
  const cycle = findCycle(successors);
  return cycle === undefined ? [] : [`prerequisite cycle: ${cycle.join(' -> ')}`];
}
