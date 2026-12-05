import { fastify, type FastifyServerOptions } from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';

import { registerDocs } from './docs.ts';
import { registerRoutes } from './routes/index.ts';

export interface ServerOptions {
  readonly logger?: FastifyServerOptions['logger'];
}

export function createServer(options: ServerOptions = {}) {
  const app = fastify({ logger: options.logger ?? false }).withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  return app;
}

export type App = ReturnType<typeof createServer>;

// Docs register first: @fastify/swagger only sees routes added after it.
export async function registerApp(app: App): Promise<void> {
  await registerDocs(app);
  await registerRoutes(app);
}

export async function buildApp(options: ServerOptions = {}): Promise<App> {
  const app = createServer(options);
  await registerApp(app);
  return app;
}
