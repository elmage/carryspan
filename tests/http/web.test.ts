import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { App, ServerOptions } from '../../src/http/app.ts';
import { buildTestApp } from '../support/build-test-app.ts';
import { DEFAULT_WEB_ROOT } from '../../src/http/web.ts';

interface OpenApiDocument {
  readonly paths?: Record<string, unknown>;
}

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const INDEX_HTML = '<!doctype html><main>carryspan</main>';
const APP_SCRIPT = 'console.log("carryspan");';
// The whole documented API, sorted. Any served UI file that leaked into the spec adds a path.
const API_PATHS = [
  '/agent/status',
  '/health',
  '/skill-profiles',
  '/skill-profiles/{id}',
  '/skill-profiles/{id}/gap-analysis',
  '/skill-profiles/{id}/goal-mapping',
  '/skill-profiles/{id}/learning-path',
  '/skill-profiles/{id}/path-versions',
  '/skill-profiles/{id}/path-versions/{version}',
  '/skill-profiles/{id}/progress',
  '/skill-profiles/{id}/progress/steps/{skillId}/done',
];
const UI_CONTENT_SECURITY_POLICY =
  "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'";

describe('web UI static serving', () => {
  let webRoot: string;
  const apps: App[] = [];

  const build = async (root?: string, logger?: ServerOptions['logger']): Promise<App> => {
    const app = await buildTestApp({ webRoot: root, logger });
    apps.push(app);
    return app;
  };

  beforeEach(() => {
    webRoot = mkdtempSync(join(tmpdir(), 'carryspan-web-'));
    writeFileSync(join(webRoot, 'index.html'), INDEX_HTML);
    mkdirSync(join(webRoot, 'assets'));
    writeFileSync(join(webRoot, 'assets', 'app.js'), APP_SCRIPT);
  });

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
    rmSync(webRoot, { recursive: true, force: true });
  });

  it('points the default web root at web/dist in the repository', () => {
    expect(DEFAULT_WEB_ROOT).toBe(join(REPO_ROOT, 'web', 'dist') + sep);
  });

  it('serves index.html at the root path', async () => {
    const app = await build(webRoot);

    const response = await app.inject({ method: 'GET', url: '/' });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toMatch(/text\/html/);
    expect(response.body).toBe(INDEX_HTML);
  });

  it('serves built assets from their path under the web root', async () => {
    const app = await build(webRoot);

    const response = await app.inject({ method: 'GET', url: '/assets/app.js' });

    expect(response.statusCode).toBe(200);
    expect(response.body).toBe(APP_SCRIPT);
  });

  it('keeps GET /health answering from the API', async () => {
    const app = await build(webRoot);

    const response = await app.inject({ method: 'GET', url: '/health' });

    expect(response.json()).toEqual({ status: 'ok' });
  });

  it('keeps Swagger UI at /docs/ with its own content security policy', async () => {
    const app = await build(webRoot);

    const response = await app.inject({ method: 'GET', url: '/docs/' });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-security-policy']).toBeDefined();
    expect(response.headers['content-security-policy']).not.toBe(UI_CONTENT_SECURITY_POLICY);
  });

  it('keeps static files out of the OpenAPI spec', async () => {
    const app = await build(webRoot);

    const spec = (await app.inject({ method: 'GET', url: '/docs/json' })).json<OpenApiDocument>();

    expect(Object.keys(spec.paths ?? {}).toSorted()).toEqual(API_PATHS);
  });

  it.each(['/', '/assets/app.js'])('sends the security headers with %s', async (url) => {
    const app = await build(webRoot);

    const response = await app.inject({ method: 'GET', url });

    expect(response.headers['content-security-policy']).toBe(UI_CONTENT_SECURITY_POLICY);
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
  });

  it('does not put the UI content security policy on API responses', async () => {
    const app = await build(webRoot);

    const response = await app.inject({ method: 'GET', url: '/health' });

    expect(response.headers['content-security-policy']).toBeUndefined();
  });

  it('sends no UI headers for a path that is not a built file', async () => {
    const app = await build(webRoot);

    const response = await app.inject({ method: 'GET', url: '/assets/missing.js' });

    expect(response.statusCode).toBe(404);
    expect(response.headers['content-security-policy']).toBeUndefined();
  });

  it('starts API-only and returns 404 for the root path when the web root is missing', async () => {
    const app = await build(join(webRoot, 'does-not-exist'));

    const root = await app.inject({ method: 'GET', url: '/' });
    const health = await app.inject({ method: 'GET', url: '/health' });

    expect(root.statusCode).toBe(404);
    expect(health.statusCode).toBe(200);
  });

  it('logs one warning that names the missing web root', async () => {
    const logLines: string[] = [];
    const missingRoot = join(webRoot, 'does-not-exist');

    await build(missingRoot, {
      level: 'warn',
      stream: {
        write: (line: string) => {
          logLines.push(line);
        },
      },
    });

    expect(logLines).toHaveLength(1);
    expect(logLines.join('')).toContain('web UI not found');
    expect(logLines.join('')).toContain(missingRoot);
  });
});
