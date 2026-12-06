import { fastify, type FastifyServerOptions } from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';

import { registerDocs } from './docs.ts';
import { registerRoutes } from './routes/index.ts';
import { registerWebUi } from './web.ts';

export interface ServerOptions {
  readonly logger?: FastifyServerOptions['logger'];
  // Directory of the built UI (web/dist). Left unset, the UI is not served.
  readonly webRoot?: string;
}

export function createServer(options: ServerOptions = {}) {
  const app = fastify({ logger: options.logger ?? false }).withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  return app;
}

export type App = ReturnType<typeof createServer>;

// Docs register first: @fastify/swagger only sees routes added after it.
// The UI registers last so its file routes never shadow /docs or the API.
export async function registerApp(app: App, options: ServerOptions = {}): Promise<void> {
  await registerDocs(app);
  await registerRoutes(app);
  if (options.webRoot !== undefined) {
    await registerWebUi(app, options.webRoot);
  }
}

export async function buildApp(options: ServerOptions = {}): Promise<App> {
  const app = createServer(options);
  await registerApp(app, options);
  return app;
}
