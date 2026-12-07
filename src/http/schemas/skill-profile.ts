import { z } from 'zod';

import { skillProfileSchema } from '../../domain/skill-profile.ts';
import { wholeNumberParamSchema } from './whole-number-param.ts';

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

export const skillProfileParamsSchema = z.object({ id: wholeNumberParamSchema });
