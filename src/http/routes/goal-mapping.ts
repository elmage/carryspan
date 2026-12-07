import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';

import { mapGoalByTemplate } from '../../domain/template-goal-mapping.ts';
import type { AppServices } from '../app.ts';
import { errorResponseSchema } from '../schemas/error.ts';
import { goalMappingResponseSchema } from '../schemas/goal-mapping.ts';
import { skillProfileParamsSchema } from '../schemas/skill-profile.ts';
import { requireSkillProfile } from './require-skill-profile.ts';

const TAGS = ['goal mapping'];

export function goalMappingRoutes({
  goalTemplates,
  skillProfiles,
}: AppServices): FastifyPluginCallbackZod {
  return (app, _options, done) => {
    // The no-LLM goal mapping (docs/domain.md section 6). A GET: it only reads the stored goal.
    app.get(
      '/skill-profiles/:id/goal-mapping',
      {
        schema: {
          summary: 'Suggest target skills for the goal of a skill profile',
          description:
            'Matches the goal text to the goal templates by keyword. Nothing is stored: the ' +
            'user accepts or edits the targets, then sends them to the gap analysis or the ' +
            'learning path.',
          tags: TAGS,
          params: skillProfileParamsSchema,
          response: {
            200: goalMappingResponseSchema,
            400: errorResponseSchema,
            404: errorResponseSchema,
          },
        },
      },
      (request) =>
        mapGoalByTemplate(
          requireSkillProfile(skillProfiles, request.params.id).goal,
          goalTemplates,
        ),
    );

    done();
  };
}
