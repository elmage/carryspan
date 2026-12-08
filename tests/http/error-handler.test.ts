import type { FastifyServerOptions } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  InvalidGoalError,
  InvalidProfileError,
  PathStepNotFoundError,
  PathVersionConflictError,
  PathVersionNotFoundError,
  SkillProfileNotFoundError,
  UnknownSkillError,
} from '../../src/domain/errors.ts';
import { levelSchema } from '../../src/domain/levels.ts';
import { type App, createServer } from '../../src/http/app.ts';
import { registerErrorHandler } from '../../src/http/error-handler.ts';
import { errorResponseSchema } from '../../src/http/schemas/error.ts';

const UNKNOWN_SKILL_ID = 999;
const PYTHON = 75;
const MISSING_PROFILE_ID = 7;
const MISSING_VERSION = 3;
const RACED_PROFILE_ID = 9;
const TAKEN_VERSION = 2;
// A made-up marker that must reach the log and must never reach a response.
const LEAK_CANARY = 'leak-canary-7c1e';

// Throwaway routes that raise each error, so the handler is tested on its own, with none of the
// real routes involved.
async function buildAppWithThrowingRoutes(logger?: FastifyServerOptions['logger']): Promise<App> {
  const app = createServer(logger === undefined ? {} : { logger });
  registerErrorHandler(app);
  app.get('/unknown-skill', () => {
    throw new UnknownSkillError(UNKNOWN_SKILL_ID);
  });
  app.get('/invalid-profile', () => {
    throw new InvalidProfileError([`skill ${String(PYTHON)} is listed more than once`]);
  });
  app.get('/invalid-goal', () => {
    throw new InvalidGoalError([`target skill ${String(PYTHON)} is listed more than once`]);
  });
  app.get('/missing-profile', () => {
    throw new SkillProfileNotFoundError(MISSING_PROFILE_ID);
  });
  app.get('/missing-path-version', () => {
    throw new PathVersionNotFoundError(MISSING_PROFILE_ID, MISSING_VERSION);
  });
  app.get('/no-path-version-yet', () => {
    throw new PathVersionNotFoundError(MISSING_PROFILE_ID);
  });
  app.get('/missing-path-step', () => {
    throw new PathStepNotFoundError(PYTHON, MISSING_VERSION);
  });
  app.get('/path-version-conflict', () => {
    throw new PathVersionConflictError(RACED_PROFILE_ID, TAKEN_VERSION);
  });
  app.get('/crash', () => {
    throw new Error(LEAK_CANARY);
  });
  app.post('/level', { schema: { body: z.object({ level: levelSchema }) } }, () => ({ ok: true }));
  await app.ready();
  return app;
}

describe('error handler', () => {
  const apps: App[] = [];

  const build = async (logger?: FastifyServerOptions['logger']): Promise<App> => {
    const app = await buildAppWithThrowingRoutes(logger);
    apps.push(app);
    return app;
  };

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  it('answers an unknown skill with 400 and the id', async () => {
    const app = await build();

    const response = await app.inject({ method: 'GET', url: '/unknown-skill' });

    expect(response.statusCode).toBe(400);
    expect(response.json<unknown>()).toEqual({
      code: 'unknown-skill',
      message: 'Unknown skill id: 999',
    });
  });

  it('answers an invalid profile with 400 and every issue', async () => {
    const app = await build();

    const response = await app.inject({ method: 'GET', url: '/invalid-profile' });

    expect(response.statusCode).toBe(400);
    expect(response.json<unknown>()).toEqual({
      code: 'invalid-profile',
      message: 'Invalid skill profile: skill 75 is listed more than once',
      issues: ['skill 75 is listed more than once'],
    });
  });

  it('answers an invalid goal with 400 and every issue', async () => {
    const app = await build();

    const response = await app.inject({ method: 'GET', url: '/invalid-goal' });

    expect(response.statusCode).toBe(400);
    expect(response.json<unknown>()).toEqual({
      code: 'invalid-goal',
      message: 'Invalid goal: target skill 75 is listed more than once',
      issues: ['target skill 75 is listed more than once'],
    });
  });

  it('answers a missing skill profile with 404', async () => {
    const app = await build();

    const response = await app.inject({ method: 'GET', url: '/missing-profile' });

    expect(response.statusCode).toBe(404);
    expect(response.json<unknown>()).toEqual({
      code: 'skill-profile-not-found',
      message: 'Skill profile 7 not found',
    });
  });

  it('answers a missing path version with 404', async () => {
    const app = await build();

    const response = await app.inject({ method: 'GET', url: '/missing-path-version' });

    expect(response.statusCode).toBe(404);
    expect(response.json<unknown>()).toEqual({
      code: 'path-version-not-found',
      message: 'Path version 3 of skill profile 7 not found',
    });
  });

  it('answers a profile with no path version yet with the same 404 code', async () => {
    const app = await build();

    const response = await app.inject({ method: 'GET', url: '/no-path-version-yet' });

    expect(response.statusCode).toBe(404);
    expect(response.json<unknown>()).toEqual({
      code: 'path-version-not-found',
      message: 'Skill profile 7 has no path version yet',
    });
  });

  it('answers a skill that is not a step of the version with 404', async () => {
    const app = await build();

    const response = await app.inject({ method: 'GET', url: '/missing-path-step' });

    expect(response.statusCode).toBe(404);
    expect(response.json<unknown>()).toEqual({
      code: 'path-step-not-found',
      message: 'Skill 75 is not a step of path version 3',
    });
  });

  it('answers a version number another request stored first with 409', async () => {
    const app = await build();

    const response = await app.inject({ method: 'GET', url: '/path-version-conflict' });

    expect(response.statusCode).toBe(409);
    expect(response.json<unknown>()).toEqual({
      code: 'path-version-conflict',
      message: 'Path version 2 of skill profile 9 is already stored',
    });
  });

  it('answers a body that breaks its schema with 400 and where it breaks', async () => {
    const app = await build();

    const response = await app.inject({ method: 'POST', url: '/level', payload: { level: 0 } });

    expect(response.statusCode).toBe(400);
    expect(response.json<unknown>()).toEqual({
      code: 'invalid-request',
      message: 'The request does not match the expected shape',
      issues: [expect.stringMatching(/^body\/level: /)],
    });
  });

  it('keeps the status of a client error Fastify raised itself: malformed JSON', async () => {
    const app = await build();

    const response = await app.inject({
      method: 'POST',
      url: '/level',
      headers: { 'content-type': 'application/json' },
      payload: '{"level": ',
    });

    expect(response.statusCode).toBe(400);
    expect(response.json<{ code: string }>().code).toBe('bad-request');
  });

  it('keeps the status of a client error Fastify raised itself: unsupported media type', async () => {
    const app = await build();

    const response = await app.inject({
      method: 'POST',
      url: '/level',
      // Fastify has parsers for JSON and text/plain only, so XML is the unsupported one.
      headers: { 'content-type': 'application/xml' },
      payload: '<level>1</level>',
    });

    expect(response.statusCode).toBe(415);
    expect(response.json<{ code: string }>().code).toBe('bad-request');
  });

  it('answers any other error with a generic 500 that leaks nothing', async () => {
    const app = await build();

    const response = await app.inject({ method: 'GET', url: '/crash' });

    expect(response.statusCode).toBe(500);
    expect(response.json<unknown>()).toEqual({
      code: 'internal-error',
      message: 'Internal server error',
    });
    expect(response.body).not.toContain(LEAK_CANARY);
  });

  it('logs the real cause of a 500 for the operator', async () => {
    const lines: string[] = [];
    const app = await build({ level: 'error', stream: { write: (line) => lines.push(line) } });

    await app.inject({ method: 'GET', url: '/crash' });

    expect(lines.join('')).toContain(LEAK_CANARY);
  });

  it('answers a route that does not exist in the same body shape as every other error', async () => {
    const app = await build();

    const response = await app.inject({ method: 'GET', url: '/no-such-route' });

    expect(response.statusCode).toBe(404);
    expect(response.json<unknown>()).toEqual({ code: 'not-found', message: 'Route not found' });
    expect(errorResponseSchema.safeParse(response.json<unknown>()).success).toBe(true);
  });
});
