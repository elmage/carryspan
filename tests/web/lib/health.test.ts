import { describe, expect, it } from 'vitest';

import { HealthCheckError } from '../../../web/src/lib/health-check-error.ts';
import {
  type HealthFetch,
  type HealthFetchResponse,
  fetchHealth,
} from '../../../web/src/lib/health.ts';

const fakeResponse = (status: number, body: unknown): HealthFetchResponse => ({
  ok: status >= 200 && status < 300,
  status,
  json: (): Promise<unknown> => Promise.resolve(body),
});

async function captureHealthError(attempt: Promise<unknown>): Promise<HealthCheckError> {
  try {
    await attempt;
  } catch (error: unknown) {
    if (error instanceof HealthCheckError) return error;
    throw error;
  }
  throw new Error('expected the health check to reject');
}

describe('fetchHealth', () => {
  it('requests the relative /health path and returns the status when it is ok', async () => {
    const requested: string[] = [];
    const fetchFromApi: HealthFetch = (path) => {
      requested.push(path);
      return Promise.resolve(fakeResponse(200, { status: 'ok' }));
    };

    const health = await fetchHealth(fetchFromApi);

    expect(requested).toEqual(['/health']);
    expect(health).toEqual({ status: 'ok' });
  });

  it('rejects a non-2xx answer with the bad-status reason and names the status code', async () => {
    const fetchFromApi: HealthFetch = () => Promise.resolve(fakeResponse(503, {}));

    const error = await captureHealthError(fetchHealth(fetchFromApi));

    expect(error.reason).toBe('bad-status');
    expect(error.message).toMatch(/503/);
  });

  it('rejects a body that is not the health shape with the bad-body reason', async () => {
    const fetchFromApi: HealthFetch = () => Promise.resolve(fakeResponse(200, { status: 'down' }));

    const error = await captureHealthError(fetchHealth(fetchFromApi));

    expect(error.reason).toBe('bad-body');
    expect(error.message).toMatch(/unexpected/i);
  });

  it('rejects a body that is not valid JSON with the bad-body reason', async () => {
    const notJson = new SyntaxError('Unexpected token <');
    const fetchFromApi: HealthFetch = () =>
      Promise.resolve({ ok: true, status: 200, json: () => Promise.reject(notJson) });

    const error = await captureHealthError(fetchHealth(fetchFromApi));

    expect(error.reason).toBe('bad-body');
    expect(error.cause).toBe(notJson);
  });

  it('rejects with the unreachable reason and keeps the cause when the API cannot be reached', async () => {
    const networkFailure = new TypeError('fetch failed');
    const fetchFromApi: HealthFetch = () => Promise.reject(networkFailure);

    const error = await captureHealthError(fetchHealth(fetchFromApi));

    expect(error.reason).toBe('unreachable');
    expect(error.message).toMatch(/could not reach the API/);
    expect(error.cause).toBe(networkFailure);
  });
});
