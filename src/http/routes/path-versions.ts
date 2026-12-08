import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';

import { trackProgress } from '../../domain/path-progress.ts';
import { replanPath } from '../../domain/replan.ts';
import type { AppServices } from '../app.ts';
import { errorResponseSchema } from '../schemas/error.ts';
import { goalSkillsBodySchema } from '../schemas/goal-skills.ts';
import {
  pathVersionParamsSchema,
  pathVersionResponseSchema,
  replanResponseSchema,
} from '../schemas/path-versions.ts';
import { skillProfileParamsSchema } from '../schemas/skill-profile.ts';
import { requirePathVersion } from './require-path-version.ts';
import { requireSkillProfile } from './require-skill-profile.ts';

const TAGS = ['path versions'];
const CREATED = 201;

export function pathVersionRoutes({
  skillGraph,
  skillProfiles,
  pathVersions,
}: AppServices): FastifyPluginCallbackZod {
  return (app, _options, done) => {
    // The goal travels in the body, like the gap analysis and the learning path. This is the one
    // route that stores a version: marking a step done only changes the profile, so the version
    // list grows when the goal is posted, never behind the user's back. Reading the latest
    // version, planning and storing run in one synchronous handler on a synchronous driver, so
    // no other request of this process can store a version in between. A second process racing
    // for the same number is refused by the primary key and answered 409: posting the goal again
    // replans on top of the version that won.
    app.post(
      '/skill-profiles/:id/path-versions',
      {
        schema: {
          summary: 'Plan the path for a goal and keep it as the next version',
          description:
            'Plans from the stored profile, so a finished skill is left out, and compares with ' +
            'the latest version: what was added, removed, moved or changed, and the hours and ' +
            'the next step before and after. Answers 201 and stores the plan as a new version; ' +
            'answers 200 and stores nothing when the plan reads the same as the latest version. ' +
            'The first call stores version 1, with no diff. Answers 409 when another request ' +
            'stored the same version number first: post the goal again to replan on top of it.',
          tags: TAGS,
          params: skillProfileParamsSchema,
          body: goalSkillsBodySchema,
          response: {
            200: replanResponseSchema,
            201: replanResponseSchema,
            400: errorResponseSchema,
            404: errorResponseSchema,
            409: errorResponseSchema,
          },
        },
      },
      (request, reply) => {
        const profile = requireSkillProfile(skillProfiles, request.params.id);
        const { version, diff, isNewVersion } = replanPath(
          pathVersions.findLatest(profile.id),
          profile,
          request.body,
          skillGraph,
        );
        if (isNewVersion) {
          pathVersions.create(profile.id, version);
          reply.code(CREATED);
        }
        return { path: trackProgress(version, profile), diff };
      },
    );

    app.get(
      '/skill-profiles/:id/path-versions/:version',
      {
        schema: {
          summary: 'Fetch a stored path version',
          description:
            'The version as it was planned, with the hours it had then. Versions are never ' +
            'edited, so this is the history to compare with.',
          tags: TAGS,
          params: pathVersionParamsSchema,
          response: {
            200: pathVersionResponseSchema,
            400: errorResponseSchema,
            404: errorResponseSchema,
          },
        },
      },
      (request) => {
        const profile = requireSkillProfile(skillProfiles, request.params.id);
        return requirePathVersion(pathVersions, profile.id, request.params.version);
      },
    );

    done();
  };
}
