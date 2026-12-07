import { z } from 'zod';

import { type Level, levelSchema } from './levels.ts';

// One definition of what a skill id is, shared by every file that reads ids from data.
export const skillIdSchema = z.int().positive();
export type SkillId = z.infer<typeof skillIdSchema>;

export interface Skill {
  readonly id: SkillId;
  readonly name: string;
  // null for a root. A category parent is a soft hint, never a prerequisite (docs/domain.md section 2).
  readonly parentId: SkillId | null;
}

// A hard edge from the overlay: the skill that lists it needs `skillId` at `minimumLevel` or more.
export interface Prerequisite {
  readonly skillId: SkillId;
  readonly minimumLevel: Level;
}

// A skill and the level to reach: the one shape of a goal target, a template target and a mapping
// result, so what the mapping suggests can be sent as it is to the gap analysis and the learning
// path (docs/domain.md section 6).
export const skillTargetShape = { skillId: skillIdSchema, level: levelSchema };
