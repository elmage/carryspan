import { createPathVersionRepository } from '../../src/db/path-version-repository.ts';
import { createSkillProfileRepository } from '../../src/db/skill-profile-repository.ts';
import { type App, type AppServices, type ServerOptions, buildApp } from '../../src/http/app.ts';
import { loadGoalTemplates } from '../../src/load-goal-templates.ts';
import { loadSkillGraph } from '../../src/load-skill-graph.ts';
import { openMigratedDatabase } from './open-migrated-database.ts';

export interface TestServices {
  readonly services: AppServices;
  readonly close: () => void;
}

// The real skill graph and goal templates from data/, and a fresh in-memory database, so a
// test runs against the same ids and tables as the service.
export function createTestServices(): TestServices {
  const database = openMigratedDatabase();
  const skillGraph = loadSkillGraph();
  return {
    services: {
      skillGraph,
      goalTemplates: loadGoalTemplates(skillGraph),
      // The agent is off, so a test never needs a key or the network; one that needs a model
      // replaces this through buildTestApp's replaceServices.
      goalMappingAgent: null,
      // Faults are off, so a test only meets the x-fault header when it turns them on itself.
      allowFaults: false,
      skillProfiles: createSkillProfileRepository(database.db),
      pathVersions: createPathVersionRepository(database.db),
    },
    close: database.close,
  };
}

// Closing the app closes its database too. A test that needs one service to misbehave passes
// replaceServices: it gets the real services and returns the ones the app runs on.
export async function buildTestApp(
  options: Omit<ServerOptions, 'services'> = {},
  replaceServices: (services: AppServices) => AppServices = (services) => services,
): Promise<App> {
  const { services, close } = createTestServices();
  const app = await buildApp({ ...options, services: replaceServices(services) });
  app.addHook('onClose', (_instance, done) => {
    close();
    done();
  });
  return app;
}
