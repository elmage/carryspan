import { gapAnalysisSchema } from '../../domain/gap-analysis.ts';

// Imports only Zod and domain files, so the UI can parse what the route serves (D9).
export const gapAnalysisResponseSchema = gapAnalysisSchema.meta({
  description:
    'One step per skill still to learn, ascending by skill id; the targets the profile ' +
    'already meets; and warnings, sorted by code.',
});
