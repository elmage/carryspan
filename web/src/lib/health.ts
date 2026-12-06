import { type HealthResponseBody, healthResponseSchema } from '../../../src/http/schemas/health.ts';
import { HealthCheckError } from './health-check-error.ts';

export type HealthFetchResponse = Pick<Response, 'ok' | 'status' | 'json'>;

export type HealthFetch = (path: string) => Promise<HealthFetchResponse>;

const HEALTH_PATH = '/health';
const UNEXPECTED_BODY_MESSAGE = 'health check returned an unexpected body';

async function readBody(response: HealthFetchResponse): Promise<unknown> {
  try {
    return await response.json();
  } catch (error: unknown) {
    throw new HealthCheckError('bad-body', UNEXPECTED_BODY_MESSAGE, { cause: error });
  }
}

// The fetch is injected so tests run without a network. The browser default uses the
// relative path, which the Vite dev proxy (or Fastify in production) answers.
export async function fetchHealth(
  fetchFromApi: HealthFetch = (path) => fetch(path),
): Promise<HealthResponseBody> {
  let response: HealthFetchResponse;
  try {
    response = await fetchFromApi(HEALTH_PATH);
  } catch (error: unknown) {
    throw new HealthCheckError('unreachable', `could not reach the API at ${HEALTH_PATH}`, {
      cause: error,
    });
  }

  if (!response.ok) {
    throw new HealthCheckError(
      'bad-status',
      `health check failed with status ${String(response.status)}`,
    );
  }

  const parsed = healthResponseSchema.safeParse(await readBody(response));
  if (!parsed.success) {
    throw new HealthCheckError('bad-body', UNEXPECTED_BODY_MESSAGE, { cause: parsed.error });
  }
  return parsed.data;
}
