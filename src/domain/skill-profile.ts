import { z } from 'zod';

import { assertSkillIdsKnownAndUnique } from './assert-skill-ids-known-and-unique.ts';
import type { LevelLookup } from './effort.ts';
import { InvalidProfileError } from './errors.ts';
import { NO_LEVEL, levelSchema } from './levels.ts';
import { skillIdSchema } from './skill.ts';
import type { SkillGraph } from './skill-graph.ts';

export const MINIMUM_DAILY_MINUTES = 15;
export const MAXIMUM_DAILY_MINUTES = 480;
// The goal text is sent to the LLM goal mapper later, so it is capped like any prompt input.
export const MAXIMUM_GOAL_TEXT_LENGTH = 500;

export const GOAL_TYPES = ['role', 'project', 'stack'] as const;
export const goalTypeSchema = z.enum(GOAL_TYPES);

// Shape and bounds only. Whether a skill id exists is a question for the graph (see
// assertProfileSkillsKnownAndUnique), which this schema does not hold.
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

// The level every calculation reads: 0 for a skill the profile has no row for (docs/domain.md
// section 1).
export function createLevelLookup(profile: Pick<SkillProfile, 'skills'>): LevelLookup {
  const levels = new Map(profile.skills.map(({ skillId, level }) => [skillId, level]));
  return (skillId) => levels.get(skillId) ?? NO_LEVEL;
}

export function assertProfileSkillsKnownAndUnique(profile: SkillProfile, graph: SkillGraph): void {
  assertSkillIdsKnownAndUnique(
    [{ noun: 'skill', skillIds: profile.skills.map(({ skillId }) => skillId) }],
    graph,
    (issues) => new InvalidProfileError(issues),
  );
}
