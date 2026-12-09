import { afterEach, describe, expect, it } from 'vitest';

import { createCircuitBreaker } from '../../../src/agent/circuit-breaker.ts';
import type { SkillProfile } from '../../../src/domain/skill-profile.ts';
import type { App, AppServices } from '../../../src/http/app.ts';
import { ApiError } from '../../../web/src/lib/api-error.ts';
import {
  type ApiFetch,
  analyzeGap,
  createSkillProfile,
  fetchAgentStatus,
  markStepDone,
  planPath,
  suggestTargets,
} from '../../../web/src/lib/api.ts';
import { AGENT_SETTINGS, FULLSTACK_TYPESCRIPT_MAPPING } from '../../support/agent-fixtures.ts';
import { buildTestApp } from '../../support/build-test-app.ts';
import { type FakeLlm, createFakeLlm } from '../../support/fake-llm.ts';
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

// An app whose agent answers with the fake model, and whose faults may be switched on.
async function startAppWithAgent(llm: FakeLlm, allowFaults = false): Promise<ApiFetch> {
  app = await buildTestApp({}, (services): AppServices => ({
    ...services,
    allowFaults,
    goalMappingAgent: { llm, breaker: createCircuitBreaker(AGENT_SETTINGS) },
  }));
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

  describe('the agent', () => {
    it('reads the status of a service with no key and no faults', async () => {
      const fetchFromApi = await startApp();

      const status = await fetchAgentStatus(fetchFromApi);

      expect(status).toEqual({ agentEnabled: false, faultsAllowed: false });
    });

    it('reads the status of a service with a key and faults allowed', async () => {
      const llm = createFakeLlm({ mapping: FULLSTACK_TYPESCRIPT_MAPPING });
      const fetchFromApi = await startAppWithAgent(llm, true);

      const status = await fetchAgentStatus(fetchFromApi);

      expect(status).toEqual({ agentEnabled: true, faultsAllowed: true });
    });

    it('suggests the keyword targets with the reason no_key when there is no key', async () => {
      const fetchFromApi = await startApp();
      const { id } = await createSkillProfile(PERSONA_PROFILE, fetchFromApi);

      const answer = await suggestTargets(id, { isAgentRequested: true }, fetchFromApi);

      expect(answer).toMatchObject({
        source: 'fallback',
        fallbackReason: 'no_key',
        templateId: 'ai-engineer-rag',
      });
    });

    it('suggests the targets of the agent when it is on and asked', async () => {
      const llm = createFakeLlm({ mapping: FULLSTACK_TYPESCRIPT_MAPPING });
      const fetchFromApi = await startAppWithAgent(llm);
      const { id } = await createSkillProfile(PERSONA_PROFILE, fetchFromApi);

      const answer = await suggestTargets(id, { isAgentRequested: true }, fetchFromApi);

      expect(answer).toMatchObject({ source: 'agent', templateId: 'fullstack-typescript' });
    });

    it('answers not_requested and never calls the model when the agent is not requested', async () => {
      const llm = createFakeLlm({ mapping: FULLSTACK_TYPESCRIPT_MAPPING });
      const fetchFromApi = await startAppWithAgent(llm);
      const { id } = await createSkillProfile(PERSONA_PROFILE, fetchFromApi);

      const answer = await suggestTargets(id, { isAgentRequested: false }, fetchFromApi);

      expect(answer).toMatchObject({ source: 'fallback', fallbackReason: 'not_requested' });
      expect(llm.goalTexts).toEqual([]);
    });

    it('delivers the chosen fault to the agent when the service allows faults', async () => {
      const llm = createFakeLlm({ mapping: FULLSTACK_TYPESCRIPT_MAPPING });
      const fetchFromApi = await startAppWithAgent(llm, true);
      const { id } = await createSkillProfile(PERSONA_PROFILE, fetchFromApi);

      await suggestTargets(id, { isAgentRequested: true, fault: 'refusal' }, fetchFromApi);

      expect(llm.faults).toEqual(['refusal']);
    });

    it('does not deliver a fault when the service does not allow faults', async () => {
      const llm = createFakeLlm({ mapping: FULLSTACK_TYPESCRIPT_MAPPING });
      const fetchFromApi = await startAppWithAgent(llm, false);
      const { id } = await createSkillProfile(PERSONA_PROFILE, fetchFromApi);

      await suggestTargets(id, { isAgentRequested: true, fault: 'refusal' }, fetchFromApi);

      expect(llm.faults).toEqual([undefined]);
    });
  });

  describe('the path and its progress', () => {
    async function planFirstPath(fetchFromApi: ApiFetch) {
      const { id } = await createSkillProfile(PERSONA_PROFILE, fetchFromApi);
      const first = await planPath(id, EXAMPLE_3_GOAL, fetchFromApi);
      const [firstStep, secondStep] = first.path.steps;
      if (firstStep === undefined || secondStep === undefined) {
        throw new Error('expected a path with at least two steps');
      }
      return { id, first, firstStep, secondStep };
    }

    it('stores version 1 with no diff, every step open and the first step next', async () => {
      const fetchFromApi = await startApp();

      const { first, firstStep } = await planFirstPath(fetchFromApi);

      expect(first.diff).toBeNull();
      expect(first.path.version).toBe(1);
      expect(first.path.steps.every(({ state }) => state === 'open')).toBe(true);
      expect(first.path.nextStep).toBe(firstStep.skillId);
    });

    it('marks a step done, which moves the next step and lowers the remaining hours', async () => {
      const fetchFromApi = await startApp();
      const { id, first, firstStep, secondStep } = await planFirstPath(fetchFromApi);

      const progress = await markStepDone(id, firstStep.skillId, fetchFromApi);

      const markedStep = progress.steps.find(({ skillId }) => skillId === firstStep.skillId);
      expect(markedStep?.state).toBe('done');
      expect(progress.nextStep).toBe(secondStep.skillId);
      expect(progress.remainingHours).toBe(first.path.remainingHours - firstStep.hours);
    });

    it('replans on a new version with the finished step in the diff as completed', async () => {
      const fetchFromApi = await startApp();
      const { id, firstStep } = await planFirstPath(fetchFromApi);
      const progress = await markStepDone(id, firstStep.skillId, fetchFromApi);

      const replanned = await planPath(id, EXAMPLE_3_GOAL, fetchFromApi);

      expect(replanned.path.version).toBe(2);
      expect(replanned.diff?.completed.map(({ skillId }) => skillId)).toEqual([firstStep.skillId]);
      expect(replanned.diff?.remainingHoursBefore).toBe(progress.remainingHours);
    });

    it('answers the same version with an empty diff when the goal is posted again unchanged', async () => {
      const fetchFromApi = await startApp();
      const { id } = await planFirstPath(fetchFromApi);

      const again = await planPath(id, EXAMPLE_3_GOAL, fetchFromApi);

      expect(again.path.version).toBe(1);
      expect(again.diff).toMatchObject({ added: [], removed: [], completed: [], moved: [] });
    });

    it('reports marking a step before any path was planned as a 404 with its code', async () => {
      const fetchFromApi = await startApp();
      const { id } = await createSkillProfile(PERSONA_PROFILE, fetchFromApi);

      const error = await captureApiError(markStepDone(id, 1319, fetchFromApi));

      expect(error.status).toBe(404);
      expect(error.code).toBe('path-version-not-found');
    });

    it('reports a skill that is not a step of the path as a 404 with its code', async () => {
      const fetchFromApi = await startApp();
      const { id } = await planFirstPath(fetchFromApi);

      const error = await captureApiError(markStepDone(id, UNKNOWN_SKILL_ID, fetchFromApi));

      expect(error.status).toBe(404);
      expect(error.code).toBe('path-step-not-found');
    });
  });
});
