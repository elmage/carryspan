import { z } from 'zod';

import { goalMappingSchema } from '../../domain/template-goal-mapping.ts';

// Imports only Zod and domain files, so the UI can parse what the route serves (D9).
export const goalMappingResponseSchema = goalMappingSchema
  .extend({
    rationale: z
      .string()
      .nullable()
      .meta({
        description:
          'One sentence from the agent that explains the choice. Null when the keyword matcher ' +
          'answered, because it gives no reason.',
      }),
    source: z.enum(['agent', 'keywords']).meta({
      description:
        'Who answered: the agent, or the keyword matcher. The matcher is the baseline, and it ' +
        'answers whenever the agent is off or fails.',
    }),
  })
  .meta({
    description:
      'Suggested target skills for the goal text of the profile: from the agent when it is on ' +
      'and answered, otherwise the targets of the goal template whose keywords best match it, ' +
      'or a null templateId and no targets when none matches. They are suggestions: nothing is ' +
      'stored, and the user may edit them before sending them to the gap analysis or the ' +
      'learning path.',
  });
