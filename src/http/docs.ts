import { fastifySwagger } from '@fastify/swagger';
import { fastifySwaggerUi } from '@fastify/swagger-ui';
import { jsonSchemaTransform } from 'fastify-type-provider-zod';

import type { App } from './app.ts';

export const DOCS_ROUTE_PREFIX = '/docs';

const API_TITLE = 'Carryspan API';
const API_VERSION = '0.1.0';

// Swagger UI hides its own routes from the spec, so only application routes appear.
export async function registerDocs(app: App): Promise<void> {
  await app.register(fastifySwagger, {
    openapi: { info: { title: API_TITLE, version: API_VERSION } },
    transform: jsonSchemaTransform,
  });
  await app.register(fastifySwaggerUi, { routePrefix: DOCS_ROUTE_PREFIX, staticCSP: true });
}
