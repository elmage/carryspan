import { loadConfig } from './config.ts';
import { openDatabase } from './db/client.ts';
import { migrateDatabase } from './db/migrate.ts';
import { createPathVersionRepository } from './db/path-version-repository.ts';
import { createSkillProfileRepository } from './db/skill-profile-repository.ts';
import { describeStartupError } from './describe-startup-error.ts';
import { type App, buildApp } from './http/app.ts';
import { DOCS_ROUTE_PREFIX } from './http/docs.ts';
import { DEFAULT_WEB_ROOT } from './http/web.ts';
import { loadGoalTemplates } from './load-goal-templates.ts';
import { loadSkillGraph } from './load-skill-graph.ts';

const SHUTDOWN_SIGNALS = ['SIGINT', 'SIGTERM'] as const;

function closeOnSignal(app: App): void {
  for (const signal of SHUTDOWN_SIGNALS) {
    process.once(signal, () => {
      app.close().catch((error: unknown) => {
        app.log.error({ err: error }, 'shutdown failed');
        process.exitCode = 1;
      });
    });
  }
}

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  // A broken data file throws here, so the service never listens with an unsound graph or
  // with templates that name skills it does not have.
  const skillGraph = loadSkillGraph();
  const goalTemplates = loadGoalTemplates(skillGraph);
  const { db, close: closeDatabase } = openDatabase(config.dbPath);
  // Migrations run before the server listens, so a request never meets a missing table.
  migrateDatabase(db);
  const app = await buildApp({
    logger: { level: config.logLevel },
    webRoot: DEFAULT_WEB_ROOT,
    services: {
      skillGraph,
      goalTemplates,
      skillProfiles: createSkillProfileRepository(db),
      pathVersions: createPathVersionRepository(db),
    },
  });
  app.addHook('onClose', (_instance, done) => {
    closeDatabase();
    done();
  });
  closeOnSignal(app);
  app.log.info(`skill graph loaded: ${String(skillGraph.skills.length)} skills`);
  app.log.info(`goal templates loaded: ${String(goalTemplates.length)}`);

  await app.listen({ port: config.port, host: config.host });
  app.log.info(`API docs at http://${config.host}:${String(config.port)}${DOCS_ROUTE_PREFIX}`);
}

main().catch((error: unknown) => {
  // The logger may not exist yet (config errors), so report on stderr.
  process.stderr.write(`${describeStartupError(error)}\n`);
  process.exitCode = 1;
});
