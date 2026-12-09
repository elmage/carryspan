import { afterEach, describe, expect, it, vi } from 'vitest';

import type { GapAnalysis, GoalSkills } from '../../../src/domain/gap-analysis.ts';
import type { SkillProfile } from '../../../src/domain/skill-profile.ts';
import { ApiError } from '../../../web/src/lib/api-error.ts';
import {
  type ApiFetch,
  type ApiFetchResponse,
  type ApiRequestInit,
  REQUEST_TIMEOUT_MS,
  analyzeGap,
  createSkillProfile,
  fetchAgentStatus,
  markStepDone,
  planPath,
  suggestTargets,
} from '../../../web/src/lib/api.ts';

const PROFILE: SkillProfile = {
  skills: [{ skillId: 75, level: 2, yearsOfExperience: 1.5 }],
  goal: { type: 'role', text: 'AI engineer building RAG apps' },
  dailyMinutes: 60,
};

const GOAL_SKILLS: GoalSkills = {
  targets: [{ skillId: 1319, level: 3 }],
  excludedSkillIds: [13],
};

const GAP_ANALYSIS: GapAnalysis = {
  steps: [
    {
      skillId: 1319,
      fromLevel: 0,
      toLevel: 3,
      hours: 40,
      origin: 'goal',
      requiredBy: [],
    },
  ],
  alreadyMet: [],
  warnings: [{ code: 'large-plan', severity: 'warning', skillIds: [] }],
};

const fakeResponse = (status: number, body: unknown): ApiFetchResponse => ({
  ok: status >= 200 && status < 300,
  status,
  json: (): Promise<unknown> => Promise.resolve(body),
});

const answering =
  (status: number, body: unknown): ApiFetch =>
  () =>
    Promise.resolve(fakeResponse(status, body));

interface RecordedRequest {
  readonly path: string;
  readonly init: ApiRequestInit;
}

function recording(response: ApiFetchResponse): {
  fetchFromApi: ApiFetch;
  sent: RecordedRequest[];
} {
  const sent: RecordedRequest[] = [];
  const fetchFromApi: ApiFetch = (path, init) => {
    sent.push({ path, init });
    return Promise.resolve(response);
  };
  return { fetchFromApi, sent };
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

describe('createSkillProfile', () => {
  it('posts the profile as JSON to /skill-profiles and returns the stored profile', async () => {
    const stored = { id: 7, ...PROFILE };
    const { fetchFromApi, sent } = recording(fakeResponse(201, stored));

    const result = await createSkillProfile(PROFILE, fetchFromApi);

    expect(result).toEqual(stored);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.path).toBe('/skill-profiles');
    expect(sent[0]?.init.method).toBe('POST');
    expect(sent[0]?.init.headers).toEqual({ 'content-type': 'application/json' });
    expect(JSON.parse(sent[0]?.init.body ?? 'null')).toEqual(PROFILE);
  });

  it('rejects a stored profile without an id with the bad-body reason', async () => {
    const error = await captureApiError(createSkillProfile(PROFILE, answering(201, PROFILE)));

    expect(error.reason).toBe('bad-body');
    expect(error.message).toMatch(/unexpected/i);
  });

  it('keeps the message, code and issues of a 400 error body', async () => {
    const body = {
      code: 'invalid-request',
      message: 'Invalid request',
      issues: ['dailyMinutes: Too small'],
    };

    const error = await captureApiError(createSkillProfile(PROFILE, answering(400, body)));

    expect(error.reason).toBe('api-error');
    expect(error.status).toBe(400);
    expect(error.code).toBe('invalid-request');
    expect(error.message).toBe('Invalid request');
    expect(error.issues).toEqual(['dailyMinutes: Too small']);
  });

  it('names the status when an error body is not the API contract', async () => {
    const error = await captureApiError(
      createSkillProfile(PROFILE, answering(502, '<html>Bad Gateway</html>')),
    );

    expect(error.reason).toBe('api-error');
    expect(error.status).toBe(502);
    expect(error.code).toBeUndefined();
    expect(error.message).toMatch(/502/);
  });

  it('names the status when an error body is not JSON at all', async () => {
    const notJson: ApiFetchResponse = {
      ok: false,
      status: 502,
      json: () => Promise.reject(new SyntaxError('Unexpected token <')),
    };

    const error = await captureApiError(
      createSkillProfile(PROFILE, () => Promise.resolve(notJson)),
    );

    expect(error.reason).toBe('api-error');
    expect(error.message).toMatch(/502/);
  });

  it('rejects with the unreachable reason and keeps the cause when the API cannot be reached', async () => {
    const networkFailure = new TypeError('fetch failed');

    const error = await captureApiError(
      createSkillProfile(PROFILE, () => Promise.reject(networkFailure)),
    );

    expect(error.reason).toBe('unreachable');
    expect(error.message).toMatch(/could not reach the API/);
    expect(error.cause).toBe(networkFailure);
  });

  describe('when the API never answers', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('gives up after the timeout with the unreachable reason, so the page can say so', async () => {
      vi.useFakeTimers();
      const signals: (AbortSignal | undefined)[] = [];
      const neverAnswering: ApiFetch = (_path, init) => {
        signals.push(init.signal);
        return new Promise<ApiFetchResponse>(() => undefined);
      };

      const attempt = captureApiError(createSkillProfile(PROFILE, neverAnswering));
      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
      const outcome = await Promise.race([attempt, Promise.resolve('still waiting' as const)]);

      expect(outcome).not.toBe('still waiting');
      expect(outcome).toMatchObject({
        reason: 'unreachable',
        message: 'the API did not answer within 15 seconds',
      });
      expect(signals[0]?.aborted).toBe(true);
    });

    it('does not abort a request that was answered in time', async () => {
      vi.useFakeTimers();
      const signals: (AbortSignal | undefined)[] = [];
      const answeringAtOnce: ApiFetch = (_path, init) => {
        signals.push(init.signal);
        return Promise.resolve(fakeResponse(201, { id: 7, ...PROFILE }));
      };

      await createSkillProfile(PROFILE, answeringAtOnce);
      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);

      expect(signals[0]?.aborted).toBe(false);
    });
  });

  it('rejects a success answer that is not valid JSON with the bad-body reason', async () => {
    const notJson: ApiFetchResponse = {
      ok: true,
      status: 201,
      json: () => Promise.reject(new SyntaxError('Unexpected token <')),
    };

    const error = await captureApiError(
      createSkillProfile(PROFILE, () => Promise.resolve(notJson)),
    );

    expect(error.reason).toBe('bad-body');
  });
});

describe('analyzeGap', () => {
  it('posts the goal skills to the gap-analysis path of the profile and returns the analysis', async () => {
    const { fetchFromApi, sent } = recording(fakeResponse(200, GAP_ANALYSIS));

    const result = await analyzeGap(7, GOAL_SKILLS, fetchFromApi);

    expect(result).toEqual(GAP_ANALYSIS);
    expect(sent[0]?.path).toBe('/skill-profiles/7/gap-analysis');
    expect(sent[0]?.init.method).toBe('POST');
    expect(JSON.parse(sent[0]?.init.body ?? 'null')).toEqual(GOAL_SKILLS);
  });

  it('reports a profile that does not exist with the code of the 404 body', async () => {
    const body = { code: 'skill-profile-not-found', message: 'Skill profile 7 not found' };

    const error = await captureApiError(analyzeGap(7, GOAL_SKILLS, answering(404, body)));

    expect(error.status).toBe(404);
    expect(error.code).toBe('skill-profile-not-found');
    expect(error.issues).toEqual([]);
  });

  it('rejects an analysis that is not the contract with the bad-body reason', async () => {
    const error = await captureApiError(analyzeGap(7, GOAL_SKILLS, answering(200, { steps: 1 })));

    expect(error.reason).toBe('bad-body');
  });
});

const PROGRESS = {
  version: 1,
  steps: [
    {
      skillId: 1319,
      fromLevel: 0,
      toLevel: 3,
      hours: 40,
      origin: 'goal',
      requiredBy: [],
      position: 1,
      brief: 'Learn RAG.',
      state: 'open',
    },
  ],
  totalHours: 40,
  warnings: [],
  nextStep: 1319,
  remainingHours: 40,
};

const AGENT_ANSWER = {
  templateId: 'ai-engineer-rag',
  rationale: 'The goal asks for RAG apps.',
  targets: [{ skillId: 1319, level: 3 }],
  source: 'agent',
};

const FALLBACK_ANSWER = {
  templateId: null,
  rationale: null,
  targets: [],
  source: 'fallback',
  fallbackReason: 'timeout',
};

describe('fetchAgentStatus', () => {
  it('gets /agent/status and returns what the agent can do', async () => {
    const status = { agentEnabled: true, faultsAllowed: false };
    const { fetchFromApi, sent } = recording(fakeResponse(200, status));

    const result = await fetchAgentStatus(fetchFromApi);

    expect(result).toEqual(status);
    expect(sent[0]?.path).toBe('/agent/status');
    expect(sent[0]?.init.method).toBe('GET');
  });

  it('rejects a status that is not the contract with the bad-body reason', async () => {
    const error = await captureApiError(fetchAgentStatus(answering(200, { agentEnabled: 'yes' })));

    expect(error.reason).toBe('bad-body');
  });
});

describe('suggestTargets', () => {
  const ASK_AGENT = { isAgentRequested: true } as const;

  it('gets the goal mapping of the profile with no query and no x-fault header by default', async () => {
    const { fetchFromApi, sent } = recording(fakeResponse(200, AGENT_ANSWER));

    const result = await suggestTargets(7, ASK_AGENT, fetchFromApi);

    expect(result).toEqual(AGENT_ANSWER);
    expect(sent[0]?.path).toBe('/skill-profiles/7/goal-mapping');
    expect(sent[0]?.init.method).toBe('GET');
    expect(sent[0]?.init.headers ?? {}).toEqual({});
    expect(sent[0]?.init.body).toBeUndefined();
  });

  it('adds agent=off when the agent is not requested', async () => {
    const { fetchFromApi, sent } = recording(fakeResponse(200, FALLBACK_ANSWER));

    await suggestTargets(7, { isAgentRequested: false }, fetchFromApi);

    expect(sent[0]?.path).toBe('/skill-profiles/7/goal-mapping?agent=off');
  });

  it('sends the chosen fault as the x-fault header', async () => {
    const { fetchFromApi, sent } = recording(fakeResponse(200, FALLBACK_ANSWER));

    await suggestTargets(7, { isAgentRequested: true, fault: 'unknown_skill' }, fetchFromApi);

    expect(sent[0]?.init.headers).toEqual({ 'x-fault': 'unknown_skill' });
  });

  it('returns the fallback answer with its reason', async () => {
    const result = await suggestTargets(7, ASK_AGENT, answering(200, FALLBACK_ANSWER));

    expect(result).toEqual(FALLBACK_ANSWER);
  });

  it('rejects a fallback answer with no reason with the bad-body reason', async () => {
    const withoutReason = { ...FALLBACK_ANSWER, fallbackReason: undefined };

    const error = await captureApiError(
      suggestTargets(7, ASK_AGENT, answering(200, withoutReason)),
    );

    expect(error.reason).toBe('bad-body');
  });
});

describe('planPath', () => {
  const PLANNED = { path: PROGRESS, diff: null };

  it.each([200, 201])(
    'posts the goal skills to path-versions and accepts the %s answer',
    async (status) => {
      const { fetchFromApi, sent } = recording(fakeResponse(status, PLANNED));

      const result = await planPath(7, GOAL_SKILLS, fetchFromApi);

      expect(result).toEqual(PLANNED);
      expect(sent[0]?.path).toBe('/skill-profiles/7/path-versions');
      expect(sent[0]?.init.method).toBe('POST');
      expect(JSON.parse(sent[0]?.init.body ?? 'null')).toEqual(GOAL_SKILLS);
    },
  );

  it('reports a version conflict with the code of the 409 body', async () => {
    const body = { code: 'path-version-conflict', message: 'Another request stored version 2' };

    const error = await captureApiError(planPath(7, GOAL_SKILLS, answering(409, body)));

    expect(error.status).toBe(409);
    expect(error.code).toBe('path-version-conflict');
  });

  it('rejects a plan with no steps list with the bad-body reason', async () => {
    const error = await captureApiError(
      planPath(7, GOAL_SKILLS, answering(201, { path: { version: 1 }, diff: null })),
    );

    expect(error.reason).toBe('bad-body');
  });
});

describe('markStepDone', () => {
  it('posts to the done path of the step, with no body and no content type, and returns the progress', async () => {
    const { fetchFromApi, sent } = recording(fakeResponse(200, PROGRESS));

    const result = await markStepDone(7, 1319, fetchFromApi);

    expect(result).toEqual(PROGRESS);
    expect(sent[0]?.path).toBe('/skill-profiles/7/progress/steps/1319/done');
    expect(sent[0]?.init.method).toBe('POST');
    // An empty body with a JSON content type is a 400 in Fastify.
    expect(sent[0]?.init.body).toBeUndefined();
    expect(sent[0]?.init.headers ?? {}).toEqual({});
  });

  it('reports a step that is not on the path with the code of the 404 body', async () => {
    const body = { code: 'path-step-not-found', message: 'Step 1 is not in version 1' };

    const error = await captureApiError(markStepDone(7, 1, answering(404, body)));

    expect(error.status).toBe(404);
    expect(error.code).toBe('path-step-not-found');
  });
});
