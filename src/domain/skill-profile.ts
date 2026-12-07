import { z } from 'zod';

import { InvalidProfileError, UnknownSkillError } from './errors.ts';
import { levelSchema } from './levels.ts';
import { skillIdSchema } from './skill.ts';
import type { SkillGraph } from './skill-graph.ts';

export const MINIMUM_DAILY_MINUTES = 15;
export const MAXIMUM_DAILY_MINUTES = 480;
// The goal text is sent to the LLM goal mapper later, so it is capped like any prompt input.
export const MAXIMUM_GOAL_TEXT_LENGTH = 500;

export const GOAL_TYPES = ['role', 'project', 'stack'] as const;
export const goalTypeSchema = z.enum(GOAL_TYPES);

// Shape and bounds only. Whether a skill id exists is a question for the graph (see
// assertProfileMatchesGraph), which this schema does not hold.
export const skillProfileSchema = z.object({
  skills: z.array(
    z.object({
      skillId: skillIdSchema,
      // A skill the user does not know has no entry at all, so 0 is not a level here.
      level: levelSchema,
      yearsOfExperience: z.number().min(0),
    }),
  ),
  goal: z.object({
    type: goalTypeSchema,
    text: z.string().trim().min(1).max(MAXIMUM_GOAL_TEXT_LENGTH),
  }),
  dailyMinutes: z.int().min(MINIMUM_DAILY_MINUTES).max(MAXIMUM_DAILY_MINUTES),
});

export type SkillProfile = z.infer<typeof skillProfileSchema>;

// A profile once it is stored: the id is the database's, never the client's.
export type StoredSkillProfile = SkillProfile & { readonly id: number };

// The first unknown id wins, in profile order: the user fixes one id, not a list of them.
// Repeated ids are all reported, ascending, because they are one mistake seen several times.
export function assertProfileMatchesGraph(profile: SkillProfile, graph: SkillGraph): void {
  const skillIds = profile.skills.map(({ skillId }) => skillId);

  const unknownId = skillIds.find((skillId) => !graph.hasSkill(skillId));
  if (unknownId !== undefined) throw new UnknownSkillError(unknownId);

  const repeatedIds = [...Map.groupBy(skillIds, (skillId) => skillId)]
    .filter(([, group]) => group.length > 1)
    .map(([skillId]) => skillId)
    .toSorted((first, second) => first - second);
  if (repeatedIds.length > 0) {
    throw new InvalidProfileError(
      repeatedIds.map((skillId) => `skill ${String(skillId)} is listed more than once`),
    );
  }
}
