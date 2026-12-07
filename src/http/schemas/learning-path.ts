import { learningPathSchema } from '../../domain/learning-path.ts';

// Imports only Zod and domain files, so the UI can parse what the route serves (D9).
export const learningPathResponseSchema = learningPathSchema.meta({
  description:
    'The steps still open, in the order to take them: position 1 is the next step. Each step ' +
    'has a templated brief, so the path reads the same with no LLM. The warnings are those ' +
    'of the gap analysis.',
});
