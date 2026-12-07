import type { RouteOptions } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';

import pkg from '../../package.json' with { type: 'json' };
import { type App, createServer, registerApp } from '../../src/http/app.ts';
import { buildTestApp, createTestServices } from '../support/build-test-app.ts';

interface SpecResponse {
  readonly content?: Record<string, { readonly schema?: unknown }>;
}

interface SpecOperation {
  readonly responses?: Record<string, SpecResponse>;
}

interface Spec {
  readonly info?: { readonly version?: string };
  readonly paths?: Record<string, Record<string, SpecOperation> | undefined>;
}

const openApiPath = (url: string): string => url.replace(/:(\w+)/g, '{$1}');

// Fastify adds a HEAD twin for every GET; the spec documents only the GET.
const documentedMethods = (route: RouteOptions): string[] =>
  [route.method]
    .flat()
    .map((method) => method.toLowerCase())
    .filter((method) => method !== 'head');

const hasResponseSchema = (operation: SpecOperation | undefined): boolean =>
  Object.values(operation?.responses ?? {}).some((response) =>
    Object.values(response.content ?? {}).some((media) => media.schema !== undefined),
  );

describe('OpenAPI docs', () => {
  const apps: App[] = [];

  const build = async (): Promise<App> => {
    const app = await buildTestApp();
    apps.push(app);
    return app;
  };

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  it('serves the spec at /docs/json with the Zod schema of GET /health', async () => {
    // Arrange
    const app = await build();

    // Act
    const response = await app.inject({ method: 'GET', url: '/docs/json' });
    const schema =
      response.json<Spec>().paths?.['/health']?.get?.responses?.['200']?.content?.[
        'application/json'
      ]?.schema;

    // Assert
    expect(response.statusCode).toBe(200);
    expect(schema).toMatchObject({ type: 'object', properties: { status: {} } });
    expect(JSON.stringify(schema)).toContain('"ok"');
  });

  it('reports the package.json version as the API version', async () => {
    const app = await build();

    const spec = (await app.inject({ method: 'GET', url: '/docs/json' })).json<Spec>();

    expect(spec.info?.version).toBe(pkg.version);
  });

  it('lists every registered route in the spec with a response schema', async () => {
    // Arrange: collect routes as they register, through the same registerApp that buildApp uses.
    const routes: RouteOptions[] = [];
    const { services, close } = createTestServices();
    const app = createServer();
    apps.push(app);
    app.addHook('onClose', (_instance, done) => {
      close();
      done();
    });
    app.addHook('onRoute', (route) => {
      routes.push(route);
    });
    await registerApp(app, { services });
    await app.ready();

    // Act
    const spec = app.swagger() as Spec;
    const documented = routes
      .filter((route) => route.schema?.hide !== true)
      .flatMap((route) => documentedMethods(route).map((method) => ({ route, method })));

    // Assert
    expect(documented.map(({ route, method }) => `${method} ${route.url}`)).toEqual(
      expect.arrayContaining([
        'get /health',
        'post /skill-profiles',
        'get /skill-profiles/:id',
        'post /skill-profiles/:id/gap-analysis',
        'post /skill-profiles/:id/learning-path',
        'get /skill-profiles/:id/goal-mapping',
        'post /skill-profiles/:id/path-versions',
        'get /skill-profiles/:id/path-versions/:version',
        'get /skill-profiles/:id/progress',
        'post /skill-profiles/:id/progress/steps/:skillId/done',
      ]),
    );
    for (const { route, method } of documented) {
      const operation = spec.paths?.[openApiPath(route.url)]?.[method];
      expect(
        operation,
        `${method.toUpperCase()} ${route.url} is missing from the spec`,
      ).toBeDefined();
      expect(
        hasResponseSchema(operation),
        `${method.toUpperCase()} ${route.url} has no response schema in the spec`,
      ).toBe(true);
    }
  });

  it('serves Swagger UI at /docs/ with a content-security-policy header', async () => {
    const app = await build();

    const response = await app.inject({ method: 'GET', url: '/docs/' });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toMatch(/text\/html/);
    expect(response.headers['content-security-policy']).toBeDefined();
  });

  it('keeps the docs routes themselves out of the spec', async () => {
    const app = await build();

    const spec = (await app.inject({ method: 'GET', url: '/docs/json' })).json<Spec>();

    expect(Object.keys(spec.paths ?? {}).filter((path) => path.startsWith('/docs'))).toEqual([]);
  });
});
