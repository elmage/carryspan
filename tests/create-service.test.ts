import Database from 'better-sqlite3';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Config } from '../src/config.ts';
import { createService } from '../src/create-service.ts';
import type { App } from '../src/http/app.ts';
import { loadGoalTemplates } from '../src/load-goal-templates.ts';
import { loadSkillGraph } from '../src/load-skill-graph.ts';
import { canBindLocalPort } from './support/can-bind-local-port.ts';
import { errorRejectedBy } from './support/error-rejected-by.ts';

const IN_MEMORY_DATABASE = ':memory:';
// listen rejects at once for a port outside 0 to 65535, so a failing listen needs no socket.
const OUT_OF_RANGE_PORT = 70_000;
const CAN_BIND = await canBindLocalPort();

function configFor(dbPath: string): Config {
  return { port: 0, host: '127.0.0.1', dbPath, logLevel: 'silent' };
}

// Counts the real closes and still performs them. Install it after any setup that opens a
// database of its own, or that connection is counted too.
function watchDatabaseCloses() {
  return vi.spyOn(Database.prototype, 'close');
}

// The first migration creates skill_profiles with a plain CREATE TABLE, so a database that
// already has that table makes the migration fail for real. Call it before spying on close: it
// opens a database of its own.
function createDatabaseThatBlocksMigration(directory: string): string {
  const databasePath = join(directory, 'conflicting.db');
  const setup = new Database(databasePath);
  setup.exec('CREATE TABLE skill_profiles (id INTEGER PRIMARY KEY)');
  setup.close();
  return databasePath;
}

// Starts the service with a logger that keeps every JSON line. The array keeps filling while the
// app runs, so read it after the step under test. The caller closes the app.
async function startCapturingLogs(
  config: Config,
): Promise<{ app: App; lines: readonly unknown[] }> {
  const lines: unknown[] = [];
  const stream = {
    write: (chunk: string): void => {
      lines.push(JSON.parse(chunk));
    },
  };
  const app = await createService(config, { logger: { level: 'info', stream } });
  return { app, lines };
}

async function logLinesOfStartUp(config: Config): Promise<readonly unknown[]> {
  const { app, lines } = await startCapturingLogs(config);
  await app.close();
  return lines;
}

describe('createService', () => {
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'carryspan-service-'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(directory, { recursive: true, force: true });
  });

  it('closes the database once when the app closes', async () => {
    const closes = watchDatabaseCloses();
    const app = await createService(configFor(IN_MEMORY_DATABASE));

    await app.close();

    expect(closes).toHaveBeenCalledTimes(1);
  });

  it('closes the database and rejects when a migration fails', async () => {
    const databasePath = createDatabaseThatBlocksMigration(directory);
    const closes = watchDatabaseCloses();

    const error = await errorRejectedBy(createService(configFor(databasePath)));

    expect(error).toHaveProperty('message', expect.stringMatching(/skill_profiles/));
    expect(closes).toHaveBeenCalledTimes(1);
  });

  it('rejects with both errors when a migration fails and the database then fails to close', async () => {
    const databasePath = createDatabaseThatBlocksMigration(directory);
    vi.spyOn(Database.prototype, 'close').mockImplementation(() => {
      throw new Error('disk gone');
    });

    const error = await errorRejectedBy(createService(configFor(databasePath)));

    expect(error).toBeInstanceOf(AggregateError);
    expect(error).toHaveProperty('message', 'Start-up failed and the database did not close');
    expect(error).toHaveProperty('errors.length', 2);
    // The start-up failure comes first.
    expect(error).toHaveProperty('errors.0.message', expect.stringMatching(/skill_profiles/));
    expect(error).toHaveProperty('errors.1.message', 'disk gone');
  });

  it('closes the database and rejects when the app cannot be built', async () => {
    // A regular file where the UI directory should be: the static-file plugin refuses it.
    const webRoot = join(directory, 'web-root');
    writeFileSync(webRoot, '');
    const closes = watchDatabaseCloses();

    const error = await errorRejectedBy(createService(configFor(IN_MEMORY_DATABASE), { webRoot }));

    expect(error).toHaveProperty('message', expect.stringMatching(/must be a directory/));
    expect(closes).toHaveBeenCalledTimes(1);
  });

  it('rejects the close of the app when closing the database throws', async () => {
    vi.spyOn(Database.prototype, 'close').mockImplementation(() => {
      throw new Error('disk gone');
    });
    const app = await createService(configFor(IN_MEMORY_DATABASE));

    const error = await errorRejectedBy(app.close());

    expect(error).toHaveProperty('message', 'disk gone');
  });

  describe('start-up log lines', () => {
    it('logs the number of skills as a field, not in the message', async () => {
      const lines = await logLinesOfStartUp(configFor(IN_MEMORY_DATABASE));

      expect(lines).toContainEqual(
        expect.objectContaining({
          msg: 'skill graph loaded',
          skills: loadSkillGraph().skills.length,
        }),
      );
    });

    it('logs the number of goal templates as a field, not in the message', async () => {
      const lines = await logLinesOfStartUp(configFor(IN_MEMORY_DATABASE));

      expect(lines).toContainEqual(
        expect.objectContaining({
          msg: 'goal templates loaded',
          templates: loadGoalTemplates(loadSkillGraph()).length,
        }),
      );
    });

    it('logs at the level of the configuration when no logger is given', async () => {
      const app = await createService({ ...configFor(IN_MEMORY_DATABASE), logLevel: 'warn' });
      const { level } = app.log;
      await app.close();

      expect(level).toBe('warn');
    });

    it('does not log the address of the API docs when the server fails to listen', async () => {
      const { app, lines } = await startCapturingLogs(configFor(IN_MEMORY_DATABASE));

      await errorRejectedBy(app.listen({ host: '127.0.0.1', port: OUT_OF_RANGE_PORT }));
      await app.close();

      expect(lines).not.toContainEqual(expect.objectContaining({ msg: 'API docs available' }));
    });

    // Needs a real socket, so it runs only where the environment lets a process bind one. It
    // listens on port 0 so it never meets a busy port; the logged address is the configured one.
    it.runIf(CAN_BIND)(
      'logs the configured address of the API docs as a field once the server listens',
      async () => {
        const { app, lines } = await startCapturingLogs({
          ...configFor(IN_MEMORY_DATABASE),
          port: 3000,
        });

        await app.listen({ host: '127.0.0.1', port: 0 });
        await app.close();

        expect(lines).toContainEqual(
          expect.objectContaining({
            msg: 'API docs available',
            url: 'http://127.0.0.1:3000/docs',
          }),
        );
      },
    );
  });
});
