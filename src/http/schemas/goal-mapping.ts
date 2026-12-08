import { z } from 'zod';

import { FALLBACK_REASONS } from '../../domain/fallback-reasons.ts';
import { goalMappingSchema } from '../../domain/template-goal-mapping.ts';

// Imports only Zod and domain files, so the UI can parse what the route serves (D9).
const agentAnswerSchema = goalMappingSchema.extend({
  rationale: z.string().meta({
    description: 'One sentence from the agent that explains the choice.',
  }),
  source: z.literal('agent').meta({ description: 'The agent answered.' }),
});

const fallbackAnswerSchema = goalMappingSchema.extend({
  rationale: z.null().meta({
    description: 'Always null: the keyword matcher gives no reason for its choice.',
  }),
  source: z.literal('fallback').meta({
    description:
      'The keyword matcher answered. It is the baseline, and exactly what it returns on its own.',
  }),
  fallbackReason: z.enum(FALLBACK_REASONS).meta({
    description:
      'Why the agent did not answer. no_key: the agent is off. timeout: it took longer than ' +
      'the limit. malformed: its reply was cut off or broke the contract. refusal: the model ' +
      'declined to answer. unknown_id: its reply named a template or skill that does not exist. ' +
      'unavailable: the API or the network failed in any other way. circuit_open: the agent is ' +
      'paused for a minute after three failures in a row, so no call was made.',
  }),
});

export const goalMappingResponseSchema = z
  .discriminatedUnion('source', [agentAnswerSchema, fallbackAnswerSchema])
  .meta({
    description:
      'Suggested target skills for the goal text of the profile: from the agent when it is on ' +
      'and answered, otherwise the targets of the goal template whose keywords best match it, ' +
      'or a null templateId and no targets when none matches. They are suggestions: nothing is ' +
      'stored, and the user may edit them before sending them to the gap analysis or the ' +
      'learning path.',
  });
