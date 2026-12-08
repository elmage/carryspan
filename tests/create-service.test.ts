import Database from 'better-sqlite3';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Config } from '../src/config.ts';
import { createService } from '../src/create-service.ts';
import type { App, ServerOptions } from '../src/http/app.ts';
import { loadGoalTemplates } from '../src/load-goal-templates.ts';
import { loadSkillGraph } from '../src/load-skill-graph.ts';
import { AGENT_SETTINGS, FULLSTACK_TYPESCRIPT_MAPPING } from './support/agent-fixtures.ts';
import { canBindLocalPort } from './support/can-bind-local-port.ts';
import { errorRejectedBy } from './support/error-rejected-by.ts';
import { type Fault, createFaultFetch } from './support/fault-fetch.ts';
import { PERSONA_SKILLS } from './support/persona-skill-graph.ts';
import { PINO_WARN_LEVEL, createLineCapture } from './support/recording-log.ts';

const IN_MEMORY_DATABASE = ':memory:';
// listen rejects at once for a port outside 0 to 65535, so a failing listen needs no socket.
const OUT_OF_RANGE_PORT = 70_000;
const FAULTS_ON_MESSAGE = 'fault injection is on: the x-fault header can make the agent fail';
const CAN_BIND = await canBindLocalPort();

function configFor(dbPath: string): Config {
  return {
    port: 0,
    host: '127.0.0.1',
    dbPath,
    logLevel: 'silent',
    agent: null,
    allowFaults: false,
  };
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
  const { lines, stream } = createLineCapture();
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

describe('createService with the goal mapping agent', () => {
  const AGENT_CONFIG: Config = { ...configFor(IN_MEMORY_DATABASE), agent: AGENT_SETTINGS };
  const RAG_GOAL_TEXT = 'AI engineer building RAG apps';
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // The SDK takes the global fetch when its client is built, so stubbing it before createService
  // puts the fault between the service and the network.
  // `times` asks for the mapping that many times on one service and returns the last response, so
  // a test can see what a run of failures does to the requests after it.
  async function mapGoalThroughService(
    config: Config,
    fault: Fault,
    { logger, times = 1 }: { logger?: ServerOptions['logger']; times?: number } = {},
  ) {
    const faultFetch = createFaultFetch(fault);
    vi.stubGlobal('fetch', faultFetch.fetch);
    const app = await createService(config, logger === undefined ? {} : { logger });
    try {
      const created = await app.inject({
        method: 'POST',
        url: '/skill-profiles',
        payload: {
          skills: PERSONA_SKILLS,
          goal: { type: 'role', text: RAG_GOAL_TEXT },
          dailyMinutes: 60,
        },
      });
      const { id } = created.json<{ id: number }>();
      const request = { method: 'GET', url: `/skill-profiles/${String(id)}/goal-mapping` } as const;
      const responses = [];
      for (let repeat = 0; repeat < times; repeat += 1) responses.push(await app.inject(request));
      const response = responses.at(-1);
      if (response === undefined) throw new RangeError('times must be at least 1');
      return { response, faultFetch };
    } finally {
      await app.close();
    }
  }

  describe('start-up log line', () => {
    it('says that the agent is off when the configuration has none', async () => {
      const lines = await logLinesOfStartUp(configFor(IN_MEMORY_DATABASE));

      expect(lines).toContainEqual(
        expect.objectContaining({ msg: 'goal mapping agent', enabled: false }),
      );
    });

    it('says that the agent is on and which model it uses, and never logs the key', async () => {
      const lines = await logLinesOfStartUp(AGENT_CONFIG);

      expect(lines).toContainEqual(
        expect.objectContaining({
          msg: 'goal mapping agent',
          enabled: true,
          model: AGENT_SETTINGS.model,
        }),
      );
      expect(JSON.stringify(lines)).not.toContain(AGENT_SETTINGS.apiKey);
    });

    // A switch that lets a header make the agent fail must show in the first lines of the log of
    // whoever sets it, at a level that stands out.
    it('warns that fault injection is on when the configuration allows it', async () => {
      const lines = await logLinesOfStartUp({ ...AGENT_CONFIG, allowFaults: true });

      expect(lines).toContainEqual(
        expect.objectContaining({ level: PINO_WARN_LEVEL, msg: FAULTS_ON_MESSAGE }),
      );
    });

    it('does not mention fault injection when the configuration does not allow it', async () => {
      const lines = await logLinesOfStartUp(AGENT_CONFIG);

      expect(JSON.stringify(lines)).not.toContain('fault injection');
    });
  });

  describe('GET /skill-profiles/:id/goal-mapping', () => {
    it('answers from the agent when the configuration has a key', async () => {
      const { response, faultFetch } = await mapGoalThroughService(AGENT_CONFIG, {
        kind: 'message',
        text: JSON.stringify(FULLSTACK_TYPESCRIPT_MAPPING),
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ ...FULLSTACK_TYPESCRIPT_MAPPING, source: 'agent' });
      expect(faultFetch.requests).toHaveLength(1);
    });

    it('answers 200 from the keywords when the agent fails', async () => {
      const { response } = await mapGoalThroughService(AGENT_CONFIG, {
        kind: 'http-error',
        status: 500,
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({
        templateId: 'ai-engineer-rag',
        rationale: null,
        source: 'fallback',
        fallbackReason: 'unavailable',
      });
    });

    // One breaker for the whole service, built from the configuration: three requests that end in
    // a failure of the API open it, and the fourth never reaches the network. A 5xx is tried twice,
    // so the three requests make six calls.
    it('stops calling the API after three failing requests in a row', async () => {
      const { response, faultFetch } = await mapGoalThroughService(
        AGENT_CONFIG,
        { kind: 'http-error', status: 500 },
        { times: 4 },
      );

      expect(response.json()).toMatchObject({ source: 'fallback', fallbackReason: 'circuit_open' });
      expect(faultFetch.requests).toHaveLength(6);
    });

    // The log of an unexpected failure carries the error itself, so this runs the real logger and
    // looks at every line it wrote, not only at the line of the agent.
    it.each([
      ['a failure nobody expected', { kind: 'http-error', status: 302 }],
      ['a reply that is not JSON', { kind: 'message', text: 'this is { not json' }],
      ['a server that fails', { kind: 'http-error', status: 500 }],
    ] as const)('never logs the goal text or the key after %s', async (_description, fault) => {
      const { lines, stream } = createLineCapture();

      await mapGoalThroughService(AGENT_CONFIG, fault, { logger: { level: 'info', stream } });

      const text = JSON.stringify(lines);
      expect(text).toContain('goal mapped by keywords after the agent failed');
      expect(text).not.toContain(RAG_GOAL_TEXT);
      expect(text).not.toContain(AGENT_SETTINGS.apiKey);
    });

    it('answers from the keywords and never touches the network when the configuration has no agent', async () => {
      const { response, faultFetch } = await mapGoalThroughService(configFor(IN_MEMORY_DATABASE), {
        kind: 'message',
        text: JSON.stringify(FULLSTACK_TYPESCRIPT_MAPPING),
      });

      expect(response.json()).toMatchObject({
        templateId: 'ai-engineer-rag',
        source: 'fallback',
        fallbackReason: 'no_key',
      });
      expect(faultFetch.requests).toEqual([]);
    });
  });
});
