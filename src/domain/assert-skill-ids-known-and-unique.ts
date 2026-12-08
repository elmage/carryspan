import { type IssuesErrorFactory, UnknownSkillError } from './errors.ts';
import { findDuplicates } from './find-duplicates.ts';
import type { SkillGraph } from './skill-graph.ts';
import type { SkillId } from './skill.ts';

// One list of ids to check. The noun names one item in messages, such as "target skill".
export interface NamedSkillIds {
  readonly noun: string;
  readonly skillIds: readonly SkillId[];
}

// The first unknown id across the lists wins, in list order: the user fixes one id, not a
// list of them. The error names the list that held it. Repeated ids are all reported, per list
// and ascending, because each is one mistake seen several times. The caller creates the error
// for repeats, because only it knows whether the lists are a profile or a goal, and a client
// branches on that.
export function assertSkillIdsKnownAndUnique(
  lists: readonly NamedSkillIds[],
  graph: SkillGraph,
  createRepeatedIdsError: IssuesErrorFactory,
): void {
  for (const { noun, skillIds } of lists) {
    const unknownId = skillIds.find((skillId) => !graph.hasSkill(skillId));
    if (unknownId !== undefined) throw new UnknownSkillError(unknownId, noun);
  }

  const issues = lists.flatMap(({ noun, skillIds }) =>
    repeatedIds(skillIds).map((skillId) => `${noun} ${String(skillId)} is listed more than once`),
  );
  if (issues.length > 0) throw createRepeatedIdsError(issues);
}

function repeatedIds(skillIds: readonly SkillId[]): SkillId[] {
  return findDuplicates(skillIds, (skillId) => skillId)
    .map(([skillId]) => skillId)
    .toSorted((first, second) => first - second);
}
