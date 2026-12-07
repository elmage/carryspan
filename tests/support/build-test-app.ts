import { createSkillProfileRepository } from '../../src/db/skill-profile-repository.ts';
import { type App, type AppServices, type ServerOptions, buildApp } from '../../src/http/app.ts';
import { loadSkillGraph } from '../../src/load-skill-graph.ts';
import { openMigratedDatabase } from './open-migrated-database.ts';

export interface TestServices {
  readonly services: AppServices;
  readonly close: () => void;
}

// The real skill graph from data/, and a fresh in-memory database, so a test runs against the
// same ids and tables as the service.
export function createTestServices(): TestServices {
  const database = openMigratedDatabase();
  return {
    services: {
      skillGraph: loadSkillGraph(),
      skillProfiles: createSkillProfileRepository(database.db),
    },
    close: database.close,
  };
}

// Closing the app closes its database too.
export async function buildTestApp(options: Omit<ServerOptions, 'services'> = {}): Promise<App> {
  const { services, close } = createTestServices();
  const app = await buildApp({ ...options, services });
  app.addHook('onClose', (_instance, done) => {
    close();
    done();
  });
  return app;
}
