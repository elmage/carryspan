import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { App } from '../../../src/http/app.ts';
import { buildTestApp } from '../../support/build-test-app.ts';

describe('GET /health', () => {
  let app: App;

  beforeEach(async () => {
    app = await buildTestApp();
  });

  afterEach(async () => {
    await app.close();
  });

  it('responds 200 with status ok', async () => {
    // Act
    const response = await app.inject({ method: 'GET', url: '/health' });

    // Assert
    expect(response.statusCode).toBe(200);
    expect(response.json<unknown>()).toEqual({ status: 'ok' });
  });

  it('responds 404 for a route that does not exist', async () => {
    const response = await app.inject({ method: 'GET', url: '/does-not-exist' });

    expect(response.statusCode).toBe(404);
  });
});
