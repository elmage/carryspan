import { goalMappingSchema } from '../../domain/template-goal-mapping.ts';

// Imports only Zod and domain files, so the UI can parse what the route serves (D9).
export const goalMappingResponseSchema = goalMappingSchema.meta({
  description:
    'The targets of the goal template whose keywords best match the goal text of the profile, ' +
    'or a null templateId and no targets when none matches. They are suggestions: nothing is ' +
    'stored, and the user may edit them before sending them to the gap analysis or the ' +
    'learning path.',
});
