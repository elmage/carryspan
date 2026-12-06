import { z } from 'zod';

// Imports only zod, so the Svelte UI can parse the same contract the route serves without
// pulling in Fastify.
export const healthResponseSchema = z.object({ status: z.literal('ok') });

export type HealthResponseBody = z.infer<typeof healthResponseSchema>;
