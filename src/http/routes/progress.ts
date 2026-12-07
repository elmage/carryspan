import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';

import { levelReachedByStep, trackProgress } from '../../domain/path-progress.ts';
import type { AppServices } from '../app.ts';
import { errorResponseSchema } from '../schemas/error.ts';
import { progressResponseSchema, stepParamsSchema } from '../schemas/progress.ts';
import { skillProfileParamsSchema } from '../schemas/skill-profile.ts';
import { requireLatestPathVersion } from './require-path-version.ts';
import { requireSkillProfile } from './require-skill-profile.ts';

const TAGS = ['progress'];

export function progressRoutes({
  skillProfiles,
  pathVersions,
}: AppServices): FastifyPluginCallbackZod {
  return (app, _options, done) => {
    app.get(
      '/skill-profiles/:id/progress',
      {
        schema: {
          summary: 'Read the progress on the latest path version',
          description:
            'Each step open or done, the next step and the hours still open. A step is done ' +
            'when the profile holds its skill at the step’s target level or higher.',
          tags: TAGS,
          params: skillProfileParamsSchema,
          response: {
            200: progressResponseSchema,
            400: errorResponseSchema,
            404: errorResponseSchema,
          },
        },
      },
      (request) => {
        const profile = requireSkillProfile(skillProfiles, request.params.id);
        return trackProgress(requireLatestPathVersion(pathVersions, profile.id), profile);
      },
    );

    // The skill becomes known at the step's target level in the profile; nothing else changes.
    // It does not replan: the stored hours stay as planned until the goal is posted again.
    app.post(
      '/skill-profiles/:id/progress/steps/:skillId/done',
      {
        schema: {
          summary: 'Mark a step of the latest path version done',
          description:
            'Sets the skill to the step’s target level in the profile, or leaves it where it is ' +
            'when the profile already holds it higher. The years of experience stay. Marking ' +
            'the same step again changes nothing. Answers the progress after the change.',
          tags: TAGS,
          params: stepParamsSchema,
          response: {
            200: progressResponseSchema,
            400: errorResponseSchema,
            404: errorResponseSchema,
          },
        },
      },
      (request) => {
        const { id, skillId } = request.params;
        const profile = requireSkillProfile(skillProfiles, id);
        const version = requireLatestPathVersion(pathVersions, profile.id);
        const reached = levelReachedByStep(version, skillId, profile);
        skillProfiles.setSkillLevel(profile.id, reached.skillId, reached.level);
        // Read the profile again, so the answer shows what was stored and not what was computed.
        return trackProgress(version, requireSkillProfile(skillProfiles, id));
      },
    );

    done();
  };
}
