import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';

import { mapGoal } from '../../agent/map-goal.ts';
import type { AppServices } from '../app.ts';
import { errorResponseSchema } from '../schemas/error.ts';
import {
  faultHeadersSchema,
  goalMappingQuerySchema,
  goalMappingResponseSchema,
} from '../schemas/goal-mapping.ts';
import { skillProfileParamsSchema } from '../schemas/skill-profile.ts';
import { requireSkillProfile } from './require-skill-profile.ts';

const TAGS = ['goal mapping'];

// The header as a typed read. With faults allowed the route schema has already refused any value
// outside the list, so this parse never throws; it gives the handler the narrowed type.
const requestedFaultSchema = faultHeadersSchema.shape['x-fault'];

export function goalMappingRoutes({
  goalMappingAgent,
  goalTemplates,
  skillProfiles,
  allowFaults,
}: AppServices): FastifyPluginCallbackZod {
  return (app, _options, done) => {
    // Goal mapping by the agent, or by keywords (docs/agent.md, docs/domain.md section 6). A GET:
    // it only reads the stored goal. The status never depends on the LLM: a failure falls back.
    app.get(
      '/skill-profiles/:id/goal-mapping',
      {
        schema: {
          summary: 'Suggest target skills for the goal of a skill profile',
          description:
            'Asks the agent to map the goal text to a goal template and targets when an API ' +
            'key is set, and matches the goal text to the goal templates by keyword otherwise ' +
            'or when the agent fails. Nothing is stored: the user accepts or edits the ' +
            'targets, then sends them to the gap analysis or the learning path.',
          tags: TAGS,
          params: skillProfileParamsSchema,
          querystring: goalMappingQuerySchema,
          // Left out when faults are off, so the header is then neither checked nor documented.
          ...(allowFaults ? { headers: faultHeadersSchema } : {}),
          response: {
            200: goalMappingResponseSchema,
            400: errorResponseSchema,
            404: errorResponseSchema,
          },
        },
      },
      (request) => {
        const fault = allowFaults
          ? requestedFaultSchema.parse(request.headers['x-fault'])
          : undefined;
        return mapGoal(
          requireSkillProfile(skillProfiles, request.params.id).goal,
          {
            agent: goalMappingAgent,
            templates: goalTemplates,
            isAgentRequested: request.query.agent !== 'off',
          },
          request.log,
          fault,
        );
      },
    );

    done();
  };
}
