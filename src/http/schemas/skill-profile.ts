import { z } from 'zod';

import { skillProfileSchema } from '../../domain/skill-profile.ts';

// The persona of docs/domain.md section 10, so "Try it out" in Swagger starts from a body the
// API accepts. A test posts it, so it cannot go stale.
const EXAMPLE_PROFILE = {
  skills: [
    { skillId: 1, level: 4, yearsOfExperience: 6 }, // PHP
    { skillId: 4, level: 4, yearsOfExperience: 6 }, // Laravel
    { skillId: 5, level: 3, yearsOfExperience: 5 }, // MySQL
    { skillId: 377, level: 3, yearsOfExperience: 4 }, // REST API
    { skillId: 233, level: 3, yearsOfExperience: 6 }, // Git
    { skillId: 7, level: 2, yearsOfExperience: 2 }, // JavaScript
    { skillId: 19, level: 1, yearsOfExperience: 1 }, // Redis
    { skillId: 13, level: 1, yearsOfExperience: 0.5 }, // Docker
    { skillId: 14, level: 1, yearsOfExperience: 0.5 }, // PostgreSQL
  ],
  goal: { type: 'role', text: 'AI engineer building RAG apps' },
  dailyMinutes: 60,
};

// Imports only Zod and domain files, so the UI can parse what the routes serve (D9).
export const createSkillProfileBodySchema = skillProfileSchema.meta({
  description:
    'What the user knows, where they want to go and how long they can study each day. ' +
    'Skill ids come from the skill graph; a skill left out counts as level 0.',
  examples: [EXAMPLE_PROFILE],
});

export const skillProfileResponseSchema = skillProfileSchema.extend({ id: z.int().positive() });

// Digits only, no leading zero. Number() alone also reads 1e3, 0x10, 007 and " 5" as ids, which
// would give one profile several URLs.
const POSITIVE_WHOLE_NUMBER = /^[1-9]\d*$/;

export const skillProfileParamsSchema = z.object({
  id: z
    .string()
    .regex(POSITIVE_WHOLE_NUMBER, 'must be a positive whole number written in digits')
    .transform((digits) => Number(digits))
    // A long run of digits passes the pattern but is not a safe integer; int() refuses it.
    .pipe(z.int().positive()),
});
