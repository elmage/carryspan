import { z } from 'zod';

import { pathProgressSchema } from '../../domain/path-progress.ts';
import { wholeNumberParamSchema } from './whole-number-param.ts';

// Imports only Zod, domain files and other schema files, so the UI can parse what the routes
// serve (D9).
export const stepParamsSchema = z.object({
  id: wholeNumberParamSchema,
  skillId: wholeNumberParamSchema,
});

export const progressResponseSchema = pathProgressSchema.meta({
  description:
    'The latest version with each step open or done. A step is done when the profile holds ' +
    'its skill at the step’s target level or higher. nextStep is the first open step, or ' +
    'null when none is open; remainingHours adds up the open steps.',
});
