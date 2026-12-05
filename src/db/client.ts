import Database from 'better-sqlite3';
import { type BetterSQLite3Database, drizzle } from 'drizzle-orm/better-sqlite3';

import * as schema from './schema.ts';

export interface AppDatabase {
  readonly db: BetterSQLite3Database<typeof schema>;
  readonly close: () => void;
}

export function openDatabase(path: string): AppDatabase {
  const client = new Database(path);
  // SQLite leaves foreign keys off by default; the domain tables rely on them.
  client.pragma('foreign_keys = ON');

  return {
    db: drizzle({ client, schema }),
    close: (): void => {
      client.close();
    },
  };
}
