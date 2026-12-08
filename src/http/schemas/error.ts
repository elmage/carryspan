import { z } from 'zod';

// Imports only zod, like the other schema files, so the UI can parse an error body with the
// contract the API serves.
export const ERROR_CODES = [
  'invalid-request',
  'bad-request',
  'not-found',
  'unknown-skill',
  'invalid-profile',
  'invalid-goal',
  'skill-profile-not-found',
  'path-version-not-found',
  'path-step-not-found',
  'path-version-conflict',
  'internal-error',
] as const;

export const errorResponseSchema = z.object({
  code: z.enum(ERROR_CODES),
  message: z.string(),
  // One entry per problem, when a request has several.
  issues: z.array(z.string()).optional(),
});

export type ErrorResponseBody = z.infer<typeof errorResponseSchema>;
