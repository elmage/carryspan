import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';

import { planLearningPath } from '../../domain/learning-path.ts';
import type { AppServices } from '../app.ts';
import { errorResponseSchema } from '../schemas/error.ts';
import { goalSkillsBodySchema } from '../schemas/goal-skills.ts';
import { learningPathResponseSchema } from '../schemas/learning-path.ts';
import { skillProfileParamsSchema } from '../schemas/skill-profile.ts';
import { requireSkillProfile } from './require-skill-profile.ts';

const TAGS = ['learning path'];

export function learningPathRoutes({
  skillGraph,
  skillProfiles,
}: AppServices): FastifyPluginCallbackZod {
  return (app, _options, done) => {
    // A POST because the targets travel in the body, like the gap analysis. It stores nothing.
    app.post(
      '/skill-profiles/:id/learning-path',
      {
        schema: {
          summary: 'Plan the learning path from a skill profile to a goal',
          description:
            'The gap of the stored profile, in the order to take it, each step with a templated ' +
            'brief. Computed for each request; nothing is stored. This is the path with no LLM.',
          tags: TAGS,
          params: skillProfileParamsSchema,
          body: goalSkillsBodySchema,
          response: {
            200: learningPathResponseSchema,
            400: errorResponseSchema,
            404: errorResponseSchema,
          },
        },
      },
      (request) =>
        planLearningPath(
          requireSkillProfile(skillProfiles, request.params.id),
          request.body,
          skillGraph,
        ),
    );

    done();
  };
}
