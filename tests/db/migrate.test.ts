import { sql } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';

import { type AppDatabase, openDatabase } from '../../src/db/client.ts';
import { migrateDatabase } from '../../src/db/migrate.ts';

describe('migrateDatabase', () => {
  const opened: AppDatabase[] = [];

  const open = (): AppDatabase => {
    const database = openDatabase(':memory:');
    opened.push(database);
    return database;
  };

  const tableNames = ({ db }: AppDatabase): string[] =>
    db
      .all<{ name: string }>(sql`select name from sqlite_master where type = 'table'`)
      .map(({ name }) => name);

  afterEach(() => {
    for (const { close } of opened.splice(0)) close();
  });

  it('creates the skill profile tables in an empty database', () => {
    // Arrange
    const database = open();

    // Act
    migrateDatabase(database.db);

    // Assert
    expect(tableNames(database)).toEqual(
      expect.arrayContaining(['skill_profiles', 'skill_profile_skills', 'path_versions']),
    );
  });

  it('can run again on a migrated database and keeps the tables', () => {
    const database = open();
    migrateDatabase(database.db);

    migrateDatabase(database.db);

    expect(tableNames(database)).toEqual(
      expect.arrayContaining(['skill_profiles', 'skill_profile_skills', 'path_versions']),
    );
  });
});
