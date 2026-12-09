import { z } from 'zod';

import { AGENT_FAULTS } from '../../domain/agent-faults.ts';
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
      'paused for a minute after three failures in a row, so no call was made. not_requested: ' +
      'the request said agent=off, so no call was made.',
  }),
});

// The ai-engineer-rag template of data/goal-templates.json: what the keyword matcher answers for
// the goal of the POST /skill-profiles example, "AI engineer building RAG apps". A test compares
// the fallback examples below with the live answer, so they cannot go stale.
const RAG_TEMPLATE_TARGETS = [
  { skillId: 1336, level: 1 }, // AI
  { skillId: 1574, level: 2 }, // AI Engineering
  { skillId: 559, level: 3 }, // Prompt Engineering
  { skillId: 1319, level: 3 }, // RAG
  { skillId: 558, level: 2 }, // OpenAI API
  { skillId: 1628, level: 2 }, // Claude Code
  { skillId: 75, level: 3 }, // Python
  { skillId: 612, level: 2 }, // LangChain
  { skillId: 14, level: 2 }, // PostgreSQL
  { skillId: 13, level: 2 }, // Docker
  { skillId: 377, level: 3 }, // REST API
];

// Named, so Swagger UI offers them in a list. A test checks that the validator of the agent's
// replies accepts the agent's example, so it is an answer the agent could really give.
const EXAMPLE_ANSWERS = {
  'The agent answered': {
    summary: 'The agent answered: its template, a one-sentence rationale, and its own targets.',
    value: {
      templateId: 'ai-engineer-rag',
      rationale:
        'The goal asks for an AI engineer who builds RAG apps; Redis is added for the caching ' +
        'that such apps need.',
      targets: [...RAG_TEMPLATE_TARGETS, { skillId: 19, level: 2 }], // Redis
      source: 'agent',
    },
  },
  'No API key': {
    summary: 'No API key: the agent is off and the keyword matcher answered.',
    value: {
      templateId: 'ai-engineer-rag',
      rationale: null,
      targets: RAG_TEMPLATE_TARGETS,
      source: 'fallback',
      fallbackReason: 'no_key',
    },
  },
  'The agent was switched off': {
    summary: 'The request said agent=off: the same keyword answer, with the reason not_requested.',
    value: {
      templateId: 'ai-engineer-rag',
      rationale: null,
      targets: RAG_TEMPLATE_TARGETS,
      source: 'fallback',
      fallbackReason: 'not_requested',
    },
  },
  'The agent timed out': {
    summary: 'The agent took too long: the same keyword answer, with the reason timeout.',
    value: {
      templateId: 'ai-engineer-rag',
      rationale: null,
      targets: RAG_TEMPLATE_TARGETS,
      source: 'fallback',
      fallbackReason: 'timeout',
    },
  },
};

export const goalMappingResponseSchema = z
  .discriminatedUnion('source', [agentAnswerSchema, fallbackAnswerSchema])
  .meta({
    description:
      'Suggested target skills for the goal text of the profile: from the agent when it is on ' +
      'and answered, otherwise the targets of the goal template whose keywords best match it, ' +
      'or a null templateId and no targets when none matches. They are suggestions: nothing is ' +
      'stored, and the user may edit them before sending them to the gap analysis or the ' +
      'learning path.',
    'x-examples': EXAMPLE_ANSWERS,
  });

// Off is the only value: a client that wants the agent leaves the parameter out. Any other value,
// an empty one included, is refused instead of being read as "on" by accident.
export const goalMappingQuerySchema = z.object({
  agent: z
    .enum(['off'])
    .optional()
    .meta({
      description:
        'off: do not ask the agent. The keyword matcher answers with the reason not_requested, ' +
        'whether or not an API key is set. Left out: the agent is asked when it is on.',
    }),
});

// The route has this header only when the service runs with ALLOW_FAULTS=1, so /docs shows it
// there and nowhere else.
export const faultHeadersSchema = z.object({
  'x-fault': z
    .enum(AGENT_FAULTS)
    .optional()
    .meta({
      description:
        'Makes the agent fail in the way named, instead of calling the model, to show the ' +
        'fallback. timeout: no answer within the limit. slow: the answer starts and then stalls ' +
        'until the limit. malformed: a reply that is not JSON. refusal: the model declines. ' +
        'unknown_skill: a reply that names a skill that does not exist. The breaker is the real ' +
        'one: three timeouts in a row pause the agent for every request. It needs an API key, ' +
        'since without one the agent is off and no call is made to replace.',
    }),
});
