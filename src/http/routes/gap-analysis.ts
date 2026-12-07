import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';

import { SkillProfileNotFoundError } from '../../domain/errors.ts';
import { analyzeGap } from '../../domain/gap-analysis.ts';
import type { AppServices } from '../app.ts';
import { errorResponseSchema } from '../schemas/error.ts';
import { gapAnalysisBodySchema, gapAnalysisResponseSchema } from '../schemas/gap-analysis.ts';
import { skillProfileParamsSchema } from '../schemas/skill-profile.ts';

const TAGS = ['gap analysis'];

export function gapAnalysisRoutes({
  skillGraph,
  skillProfiles,
}: AppServices): FastifyPluginCallbackZod {
  return (app, _options, done) => {
    // A POST because the targets travel in the body. It computes and stores nothing, so the
    // same request always gets the same answer.
    app.post(
      '/skill-profiles/:id/gap-analysis',
      {
        schema: {
          summary: 'Analyze the gap between a skill profile and a goal',
          description: 'Computed for each request from the stored profile; nothing is stored.',
          tags: TAGS,
          params: skillProfileParamsSchema,
          body: gapAnalysisBodySchema,
          response: {
            200: gapAnalysisResponseSchema,
            400: errorResponseSchema,
            404: errorResponseSchema,
          },
        },
      },
      (request) => {
        const profile = skillProfiles.findById(request.params.id);
        if (profile === undefined) throw new SkillProfileNotFoundError(request.params.id);
        return analyzeGap(profile, request.body, skillGraph);
      },
    );

    done();
  };
}
