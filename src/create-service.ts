import { createAnthropicLlm } from './agent/anthropic-llm.ts';
import { createCircuitBreaker } from './agent/circuit-breaker.ts';
import type { GoalMappingAgent } from './agent/map-goal.ts';
import type { AgentSettings, Config } from './config.ts';
import { openDatabase } from './db/client.ts';
import { migrateDatabase } from './db/migrate.ts';
import { createPathVersionRepository } from './db/path-version-repository.ts';
import { createSkillProfileRepository } from './db/skill-profile-repository.ts';
import type { GoalTemplate } from './domain/goal-templates-file.ts';
import type { SkillGraph } from './domain/skill-graph.ts';
import { type App, type ServerOptions, buildApp } from './http/app.ts';
import { DOCS_ROUTE_PREFIX } from './http/docs.ts';
import { DEFAULT_WEB_ROOT } from './http/web.ts';
import { loadGoalTemplates } from './load-goal-templates.ts';
import { loadSkillGraph } from './load-skill-graph.ts';

const FAULTS_ON_MESSAGE = 'fault injection is on: the x-fault header can make the agent fail';

// The LLM and the circuit breaker that guards it. The breaker lives as long as the service, so
// every request shares it: it counts the failures of the API, not of one user.
function createGoalMappingAgent(
  settings: AgentSettings,
  templates: readonly GoalTemplate[],
  skillGraph: SkillGraph,
): GoalMappingAgent {
  return {
    llm: createAnthropicLlm({ settings, templates, skillGraph }),
    breaker: createCircuitBreaker(settings),
  };
}

// Closes the database after a failed start-up and returns the error to throw. When the close
// fails too, both errors travel in an AggregateError so the close failure does not hide the
// start-up failure. It is returned, not thrown: preserve-caught-error rejects a throw in a catch
// without a cause, and a cause would make util.inspect print one of the two errors twice.
function errorAfterClosing(closeDatabase: () => void, startUpError: unknown): unknown {
  try {
    closeDatabase();
  } catch (closeError: unknown) {
    return new AggregateError(
      [startUpError, closeError],
      'Start-up failed and the database did not close',
    );
  }
  return startUpError;
}

// Everything the service needs before it listens: the data files, the database and the app
// that serves them. Closing the app closes the database.
export async function createService(
  config: Config,
  {
    webRoot = DEFAULT_WEB_ROOT,
    logger = { level: config.logLevel },
  }: Pick<ServerOptions, 'webRoot' | 'logger'> = {},
): Promise<App> {
  // A broken data file throws here, so the service never listens with an unsound graph or
  // with templates that name skills it does not have.
  const skillGraph = loadSkillGraph();
  const goalTemplates = loadGoalTemplates(skillGraph);
  const { db, close: closeDatabase } = openDatabase(config.dbPath);
  // From here on a failure must close the database: no app exists yet to do it on close.
  try {
    // Migrations run before the server listens, so a request never meets a missing table.
    migrateDatabase(db);
    const goalMappingAgent =
      config.agent === null
        ? null
        : createGoalMappingAgent(config.agent, goalTemplates, skillGraph);
    const app = await buildApp({
      logger,
      webRoot,
      services: {
        skillGraph,
        goalTemplates,
        goalMappingAgent,
        allowFaults: config.allowFaults,
        skillProfiles: createSkillProfileRepository(db),
        pathVersions: createPathVersionRepository(db),
      },
    });
    // A hook that returns a promise, so a failing close rejects app.close() and the caller can
    // log it. A callback hook that throws is an uncaught exception and the close never settles.
    app.addHook('onClose', () => Promise.resolve().then(closeDatabase));
    // Facts go in fields, so a log reader can filter on them.
    app.log.info({ skills: skillGraph.skills.length }, 'skill graph loaded');
    app.log.info({ templates: goalTemplates.length }, 'goal templates loaded');
    // On or off is the one thing a reader needs to know about the agent; the key is never logged.
    app.log.info(
      config.agent === null ? { enabled: false } : { enabled: true, model: config.agent.model },
      'goal mapping agent',
    );
    // A switch that lets a header make the agent fail must show in the log of whoever sets it.
    if (config.allowFaults) app.log.warn(FAULTS_ON_MESSAGE);
    // Logged once the server listens, so the line is never false for a listen that fails. The
    // address is the config, which is what server.ts gives listen.
    app.addHook('onListen', () => {
      app.log.info(
        { url: `http://${config.host}:${String(config.port)}${DOCS_ROUTE_PREFIX}` },
        'API docs available',
      );
    });
    return app;
  } catch (error: unknown) {
    throw errorAfterClosing(closeDatabase, error);
  }
}
