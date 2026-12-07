import { type AppDatabase, openDatabase } from '../../src/db/client.ts';
import { migrateDatabase } from '../../src/db/migrate.ts';

// A fresh in-memory database with every migration applied. The caller closes it.
export function openMigratedDatabase(): AppDatabase {
  const database = openDatabase(':memory:');
  migrateDatabase(database.db);
  return database;
}
