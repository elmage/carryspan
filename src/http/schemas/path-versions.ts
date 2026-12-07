import { z } from 'zod';

import { pathVersionSchema } from '../../domain/learning-path.ts';
import { pathDiffSchema } from '../../domain/path-diff.ts';
import { pathProgressSchema } from '../../domain/path-progress.ts';
import { wholeNumberParamSchema } from './whole-number-param.ts';

// Imports only Zod, domain files and other schema files, so the UI can parse what the routes
// serve (D9).
export const pathVersionParamsSchema = z.object({
  id: wholeNumberParamSchema,
  version: wholeNumberParamSchema,
});

export const pathVersionResponseSchema = pathVersionSchema.meta({
  description:
    'A stored version as it was planned: the steps with the hours they had then, and no ' +
    'state. A stored version never changes; read /progress for what is done now.',
});

export const replanResponseSchema = z
  .object({
    path: pathProgressSchema,
    diff: pathDiffSchema.nullable(),
  })
  .meta({
    description:
      'The version that is now the latest, with each step open or done, and what changed ' +
      'from the version before it. The diff is null for version 1, which has nothing to ' +
      'compare with.',
  });
