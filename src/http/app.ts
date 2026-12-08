import { fastify, type FastifyServerOptions } from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';

import type { GoalMappingAgent } from '../agent/map-goal.ts';
import type { PathVersionRepository } from '../db/path-version-repository.ts';
import type { SkillProfileRepository } from '../db/skill-profile-repository.ts';
import type { GoalTemplate } from '../domain/goal-templates-file.ts';
import type { SkillGraph } from '../domain/skill-graph.ts';
import { registerDocs } from './docs.ts';
import { registerErrorHandler } from './error-handler.ts';
import { registerRoutes } from './routes/index.ts';
import { registerWebUi } from './web.ts';

// What the routes read and write. They are handed in, never built by a route, so a test can
// give an app a database of its own.
export interface AppServices {
  readonly skillGraph: SkillGraph;
  readonly goalTemplates: readonly GoalTemplate[];
  // The LLM and its circuit breaker, one pair for the whole service. null when the agent is off
  // (no API key): goal mapping then uses the keyword matcher alone.
  readonly goalMappingAgent: GoalMappingAgent | null;
  // True only when ALLOW_FAULTS=1. Off, the x-fault header is neither documented nor read.
  readonly allowFaults: boolean;
  readonly skillProfiles: SkillProfileRepository;
  readonly pathVersions: PathVersionRepository;
}

export interface ServerOptions {
  readonly logger?: FastifyServerOptions['logger'];
  // Directory of the built UI (web/dist). Left unset, the UI is not served.
  readonly webRoot?: string;
  readonly services: AppServices;
}

export function createServer(options: Pick<ServerOptions, 'logger'> = {}) {
  const app = fastify({ logger: options.logger ?? false }).withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  return app;
}

export type App = ReturnType<typeof createServer>;

// Docs register first: @fastify/swagger only sees routes added after it.
// The error handler comes before the routes: a route keeps the handler that was set when it
// was added. The UI registers last so its file routes never shadow /docs or the API.
export async function registerApp(
  app: App,
  options: Pick<ServerOptions, 'webRoot' | 'services'>,
): Promise<void> {
  await registerDocs(app);
  registerErrorHandler(app);
  await registerRoutes(app, options.services);
  if (options.webRoot !== undefined) {
    await registerWebUi(app, options.webRoot);
  }
}

export async function buildApp(options: ServerOptions): Promise<App> {
  const app = createServer(options);
  await registerApp(app, options);
  return app;
}
