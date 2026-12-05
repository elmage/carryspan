import { sql } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';

import { openDatabase } from '../../src/db/client.ts';

type OpenDatabase = ReturnType<typeof openDatabase>;

describe('openDatabase', () => {
  const opened: OpenDatabase[] = [];

  const open = (): OpenDatabase => {
    const database = openDatabase(':memory:');
    opened.push(database);
    return database;
  };

  afterEach(() => {
    for (const { close } of opened.splice(0)) close();
  });

  it('opens an in-memory database and runs a query through Drizzle', () => {
    // Arrange
    const { db } = open();

    // Act
    const rows = db.all<{ answer: number }>(sql`select 1 as answer`);

    // Assert
    expect(rows).toEqual([{ answer: 1 }]);
  });

  it('enforces foreign keys, which SQLite leaves off by default', () => {
    const { db } = open();

    const rows = db.all<{ foreign_keys: number }>(sql`pragma foreign_keys`);

    expect(rows).toEqual([{ foreign_keys: 1 }]);
  });

  it('refuses queries once closed', () => {
    const { db, close } = open();

    close();

    expect(() => db.all(sql`select 1`)).toThrow(/not open/);
  });
});
