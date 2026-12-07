import { z } from 'zod';

// The stored levels. 0 (none) is never stored: a skill with no row reads as 0 (docs/domain.md section 1).
export const levelSchema = z.literal([1, 2, 3, 4]);

export type Level = z.infer<typeof levelSchema>;

// The level a calculation reads for any skill: 0 when the profile has no row for it.
export const NO_LEVEL = 0;
export const levelOrNoneSchema = z.literal([NO_LEVEL, ...levelSchema.values]);

export type LevelOrNone = z.infer<typeof levelOrNoneSchema>;

// For display and prompts only: the scale itself is the integer (docs/domain.md section 1).
export const LEVEL_NAMES = {
  0: 'none',
  1: 'beginner',
  2: 'intermediate',
  3: 'advanced',
  4: 'expert',
} as const satisfies Record<LevelOrNone, string>;

// What a level means, worded to follow the level name in a sentence.
export const LEVEL_DESCRIPTIONS = {
  1: 'follows a tutorial; needs help on real tasks',
  2: 'ships small features alone with the docs open',
  3: 'designs and reviews; debugs without help',
  4: 'knows the edge cases and trade-offs; can teach it',
} as const satisfies Record<Level, string>;
