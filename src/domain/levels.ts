import { z } from 'zod';

// The stored levels. 0 (none) is never stored: a skill with no row reads as 0 (docs/domain.md section 1).
export const levelSchema = z.literal([1, 2, 3, 4]);

export type Level = z.infer<typeof levelSchema>;

// The level a calculation reads for any skill: 0 when the profile has no row for it.
export const NO_LEVEL = 0;
export const levelOrNoneSchema = z.literal([NO_LEVEL, ...levelSchema.values]);

export type LevelOrNone = z.infer<typeof levelOrNoneSchema>;
