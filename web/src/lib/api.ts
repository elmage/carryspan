import type { z } from 'zod';

import type { GapAnalysis, GoalSkills } from '../../../src/domain/gap-analysis.ts';
import type { SkillProfile, StoredSkillProfile } from '../../../src/domain/skill-profile.ts';
import { errorResponseSchema } from '../../../src/http/schemas/error.ts';
import { gapAnalysisResponseSchema } from '../../../src/http/schemas/gap-analysis.ts';
import { skillProfileResponseSchema } from '../../../src/http/schemas/skill-profile.ts';
import { ApiError } from './api-error.ts';

export interface ApiFetchResponse {
  readonly ok: boolean;
  readonly status: number;
  readonly json: () => Promise<unknown>;
}

export interface ApiRequestInit {
  readonly method: 'GET' | 'POST';
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly signal?: AbortSignal;
}

export type ApiFetch = (path: string, init: ApiRequestInit) => Promise<ApiFetchResponse>;

const UNEXPECTED_ANSWER_MESSAGE = 'the API returned an unexpected answer';

export const REQUEST_TIMEOUT_MS = 15_000;
const TIMEOUT_MESSAGE = `the API did not answer within ${String(REQUEST_TIMEOUT_MS / 1000)} seconds`;

// The fetch is injected so tests run without a network. The browser default uses relative
// paths, which the Vite dev proxy (or Fastify in production) answers.
const browserFetch: ApiFetch = (path, init) => fetch(path, init);

export function createSkillProfile(
  profile: SkillProfile,
  fetchFromApi: ApiFetch = browserFetch,
): Promise<StoredSkillProfile> {
  return requestJson(
    fetchFromApi,
    '/skill-profiles',
    postJson(profile),
    skillProfileResponseSchema,
  );
}

export function analyzeGap(
  profileId: number,
  goal: GoalSkills,
  fetchFromApi: ApiFetch = browserFetch,
): Promise<GapAnalysis> {
  return requestJson(
    fetchFromApi,
    `/skill-profiles/${String(profileId)}/gap-analysis`,
    postJson(goal),
    gapAnalysisResponseSchema,
  );
}

function postJson(body: unknown): ApiRequestInit {
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  };
}

async function requestJson<Schema extends z.ZodType>(
  fetchFromApi: ApiFetch,
  path: string,
  init: ApiRequestInit,
  schema: Schema,
): Promise<z.output<Schema>> {
  const response = await send(fetchFromApi, path, init);
  if (!response.ok) {
    throw await toApiFailure(response);
  }

  const parsed = schema.safeParse(await readSuccessBody(response));
  if (!parsed.success) {
    throw new ApiError('bad-body', UNEXPECTED_ANSWER_MESSAGE, {
      status: response.status,
      cause: parsed.error,
    });
  }
  return parsed.data;
}

async function send(
  fetchFromApi: ApiFetch,
  path: string,
  init: ApiRequestInit,
): Promise<ApiFetchResponse> {
  // Without a limit a request that is never answered leaves the page on "Saving…" with no
  // message. The race ends the wait even for a fetch that ignores the abort signal.
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new ApiError('unreachable', TIMEOUT_MESSAGE));
    }, REQUEST_TIMEOUT_MS);
  });
  try {
    return await Promise.race([
      fetchFromApi(path, { ...init, signal: controller.signal }),
      timedOut,
    ]);
  } catch (error: unknown) {
    if (error instanceof ApiError) throw error;
    throw new ApiError('unreachable', `could not reach the API at ${path}`, { cause: error });
  } finally {
    clearTimeout(timer);
  }
}

async function readSuccessBody(response: ApiFetchResponse): Promise<unknown> {
  try {
    return await response.json();
  } catch (error: unknown) {
    throw new ApiError('bad-body', UNEXPECTED_ANSWER_MESSAGE, {
      status: response.status,
      cause: error,
    });
  }
}

// A proxy or a crash can answer with a body that is not the API's error contract (HTML, empty).
// The status is then all there is to say.
async function toApiFailure(response: ApiFetchResponse): Promise<ApiError> {
  const { status } = response;
  const parsed = errorResponseSchema.safeParse(await readErrorBody(response));
  if (!parsed.success) {
    return new ApiError('api-error', `the API answered with status ${String(status)}`, { status });
  }
  const { code, message, issues } = parsed.data;
  return new ApiError('api-error', message, { status, code, issues });
}

async function readErrorBody(response: ApiFetchResponse): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}
