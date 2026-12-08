import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';

import { assertProfileSkillsKnownAndUnique } from '../../domain/skill-profile.ts';
import type { AppServices } from '../app.ts';
import { errorResponseSchema } from '../schemas/error.ts';
import {
  createSkillProfileBodySchema,
  skillProfileParamsSchema,
  skillProfileResponseSchema,
} from '../schemas/skill-profile.ts';
import { requireSkillProfile } from './require-skill-profile.ts';

const TAGS = ['skill profiles'];
const CREATED = 201;

export function skillProfileRoutes({
  skillGraph,
  skillProfiles,
}: AppServices): FastifyPluginCallbackZod {
  return (app, _options, done) => {
    app.post(
      '/skill-profiles',
      {
        schema: {
          summary: 'Create a skill profile',
          tags: TAGS,
          body: createSkillProfileBodySchema,
          response: { 201: skillProfileResponseSchema, 400: errorResponseSchema },
        },
      },
      (request, reply) => {
        assertProfileSkillsKnownAndUnique(request.body, skillGraph);
        reply.code(CREATED);
        return skillProfiles.create(request.body);
      },
    );

    app.get(
      '/skill-profiles/:id',
      {
        schema: {
          summary: 'Fetch a skill profile',
          tags: TAGS,
          params: skillProfileParamsSchema,
          response: {
            200: skillProfileResponseSchema,
            400: errorResponseSchema,
            404: errorResponseSchema,
          },
        },
      },
      (request) => requireSkillProfile(skillProfiles, request.params.id),
    );

    done();
  };
}
