import { afterEach, describe, expect, it } from 'vitest';

import type { SkillProfile } from '../../../src/domain/skill-profile.ts';
import type { App } from '../../../src/http/app.ts';
import { ApiError } from '../../../web/src/lib/api-error.ts';
import { type ApiFetch, analyzeGap, createSkillProfile } from '../../../web/src/lib/api.ts';
import { buildTestApp } from '../../support/build-test-app.ts';
import { EXAMPLE_3_GOAL, PERSONA_SKILLS } from '../../support/persona-skill-graph.ts';

const UNKNOWN_SKILL_ID = 999_999;
const UNUSED_PROFILE_ID = 4_242;
const HTTP_OK_FIRST = 200;
const HTTP_OK_LAST = 299;

const PERSONA_PROFILE: SkillProfile = {
  skills: PERSONA_SKILLS,
  goal: { type: 'role', text: 'AI engineer building RAG apps' },
  dailyMinutes: 60,
};

// The client's fetch, answered by the real routes through Fastify's inject: no port and no
// network, so this runs where binding is not allowed, and it checks the client against the
// contract the service really serves.
function injectingFetch(app: App): ApiFetch {
  return async (path, init) => {
    const response = await app.inject({
      method: init.method,
      url: path,
      headers: init.headers,
      payload: init.body,
    });
    return {
      ok: response.statusCode >= HTTP_OK_FIRST && response.statusCode <= HTTP_OK_LAST,
      status: response.statusCode,
      json: () => Promise.resolve(response.json<unknown>()),
    };
  };
}

async function captureApiError(attempt: Promise<unknown>): Promise<ApiError> {
  try {
    await attempt;
  } catch (error: unknown) {
    if (error instanceof ApiError) return error;
    throw error;
  }
  throw new Error('expected the request to reject');
}

let app: App | undefined;

async function startApp(): Promise<ApiFetch> {
  app = await buildTestApp();
  return injectingFetch(app);
}

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe('the web API client against the real routes', () => {
  it('saves a profile and returns it with the id the database gave it', async () => {
    const fetchFromApi = await startApp();

    const stored = await createSkillProfile(PERSONA_PROFILE, fetchFromApi);

    // The API stores skills ascending by skill id (docs/domain.md section 3).
    const ascendingSkills = PERSONA_SKILLS.toSorted(
      (first, second) => first.skillId - second.skillId,
    );
    expect(Number.isInteger(stored.id)).toBe(true);
    expect(stored).toEqual({ ...PERSONA_PROFILE, skills: ascendingSkills, id: stored.id });
  });

  it('runs the gap analysis of a saved profile and parses steps and warnings', async () => {
    const fetchFromApi = await startApp();
    const { id } = await createSkillProfile(PERSONA_PROFILE, fetchFromApi);

    const analysis = await analyzeGap(id, EXAMPLE_3_GOAL, fetchFromApi);

    // Example 3 excludes Docker and Prompt Engineering, which kept skills need first.
    expect(analysis.steps.length).toBeGreaterThan(0);
    expect(analysis.warnings.map(({ code }) => code)).toContain('excluded-prerequisite');
  });

  it('reports a profile that does not exist as a 404 with its code', async () => {
    const fetchFromApi = await startApp();

    const error = await captureApiError(
      analyzeGap(UNUSED_PROFILE_ID, EXAMPLE_3_GOAL, fetchFromApi),
    );

    expect(error.status).toBe(404);
    expect(error.code).toBe('skill-profile-not-found');
    expect(error.message).not.toBe('');
  });

  it('reports a skill id that is not in the graph as a 400 with its code', async () => {
    const fetchFromApi = await startApp();
    const profile: SkillProfile = {
      ...PERSONA_PROFILE,
      skills: [{ skillId: UNKNOWN_SKILL_ID, level: 2, yearsOfExperience: 1 }],
    };

    const error = await captureApiError(createSkillProfile(profile, fetchFromApi));

    expect(error.status).toBe(400);
    expect(error.code).toBe('unknown-skill');
  });

  it('lists the problems of a body the schema refuses', async () => {
    const fetchFromApi = await startApp();
    const tooLittleTime: SkillProfile = { ...PERSONA_PROFILE, dailyMinutes: 5 };

    const error = await captureApiError(createSkillProfile(tooLittleTime, fetchFromApi));

    expect(error.status).toBe(400);
    expect(error.code).toBe('invalid-request');
    expect(error.issues.length).toBeGreaterThan(0);
  });
});
