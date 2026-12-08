import type { Config } from './config.ts';
import { openDatabase } from './db/client.ts';
import { migrateDatabase } from './db/migrate.ts';
import { createPathVersionRepository } from './db/path-version-repository.ts';
import { createSkillProfileRepository } from './db/skill-profile-repository.ts';
import { type App, type ServerOptions, buildApp } from './http/app.ts';
import { DEFAULT_WEB_ROOT } from './http/web.ts';
import { loadGoalTemplates } from './load-goal-templates.ts';
import { loadSkillGraph } from './load-skill-graph.ts';

// Everything the service needs before it listens: the data files, the database and the app
// that serves them. Closing the app closes the database.
export async function createService(
  config: Config,
  { webRoot = DEFAULT_WEB_ROOT }: Pick<ServerOptions, 'webRoot'> = {},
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
    const app = await buildApp({
      logger: { level: config.logLevel },
      webRoot,
      services: {
        skillGraph,
        goalTemplates,
        skillProfiles: createSkillProfileRepository(db),
        pathVersions: createPathVersionRepository(db),
      },
    });
    // A hook that returns a promise, so a failing close rejects app.close() and the caller can
    // log it. A callback hook that throws is an uncaught exception and the close never settles.
    app.addHook('onClose', () => Promise.resolve().then(closeDatabase));
    app.log.info(`skill graph loaded: ${String(skillGraph.skills.length)} skills`);
    app.log.info(`goal templates loaded: ${String(goalTemplates.length)}`);
    return app;
  } catch (error: unknown) {
    closeDatabase();
    throw error;
  }
}
