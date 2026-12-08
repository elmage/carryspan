import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ConfigError, DEFAULT_DB_PATH, loadConfig, loadEnvFileIfPresent } from '../src/config.ts';

describe('loadConfig', () => {
  it('returns defaults when the environment is empty', () => {
    // Arrange
    const env = {};

    // Act
    const config = loadConfig(env);

    // Assert
    expect(config).toEqual({
      port: 3000,
      host: '127.0.0.1',
      dbPath: DEFAULT_DB_PATH,
      logLevel: 'info',
      agent: null,
      allowFaults: false,
    });
  });

  it('coerces PORT from a string to a number', () => {
    expect(loadConfig({ PORT: '8080' }).port).toBe(8080);
  });

  it('reads host, database path and log level from the environment', () => {
    const config = loadConfig({ HOST: '0.0.0.0', DB_PATH: ':memory:', LOG_LEVEL: 'debug' });

    expect(config).toMatchObject({ host: '0.0.0.0', dbPath: ':memory:', logLevel: 'debug' });
  });

  it.each(['abc', '0', '70000', '3000.5'])('throws ConfigError when PORT is %s', (port) => {
    expect(() => loadConfig({ PORT: port })).toThrow(ConfigError);
  });

  it('throws ConfigError when LOG_LEVEL is not a known level', () => {
    expect(() => loadConfig({ LOG_LEVEL: 'loud' })).toThrow(ConfigError);
  });

  it('names the offending variable in the error message', () => {
    expect(() => loadConfig({ PORT: 'abc' })).toThrow(/PORT/);
  });

  describe('fault injection switch', () => {
    it('turns fault injection on when ALLOW_FAULTS is 1', () => {
      expect(loadConfig({ ALLOW_FAULTS: '1' }).allowFaults).toBe(true);
    });

    it('trims the value, because a pasted flag easily carries a newline', () => {
      expect(loadConfig({ ALLOW_FAULTS: ' 1\n' }).allowFaults).toBe(true);
    });

    // Only the exact value 1 switches faults on: "true" or "yes" must not.
    it.each([
      ['missing', {}],
      ['0', { ALLOW_FAULTS: '0' }],
      ['empty', { ALLOW_FAULTS: '' }],
      ['true', { ALLOW_FAULTS: 'true' }],
      ['2', { ALLOW_FAULTS: '2' }],
    ])('leaves fault injection off when ALLOW_FAULTS is %s', (_description, env) => {
      expect(loadConfig(env).allowFaults).toBe(false);
    });

    it('is on without an API key, and the agent stays off', () => {
      const config = loadConfig({ ALLOW_FAULTS: '1' });

      expect(config.allowFaults).toBe(true);
      expect(config.agent).toBeNull();
    });

    it('is on with an API key, and the agent is on too', () => {
      const config = loadConfig({ ALLOW_FAULTS: '1', ANTHROPIC_API_KEY: 'not-a-real-key' });

      expect(config.allowFaults).toBe(true);
      expect(config.agent).not.toBeNull();
    });

    it('is off with an API key and no ALLOW_FAULTS', () => {
      const config = loadConfig({ ANTHROPIC_API_KEY: 'not-a-real-key' });

      expect(config.allowFaults).toBe(false);
      expect(config.agent).not.toBeNull();
    });
  });

  describe('agent settings', () => {
    it.each([
      ['missing', {}],
      ['empty', { ANTHROPIC_API_KEY: '' }],
      ['blank', { ANTHROPIC_API_KEY: '   ' }],
    ])('turns the agent off when the API key is %s', (_description, env) => {
      expect(loadConfig(env).agent).toBeNull();
    });

    it('turns the agent on with the fixed settings when a key is set', () => {
      const env = { ANTHROPIC_API_KEY: 'not-a-real-key' };

      const { agent } = loadConfig(env);

      expect(agent).toEqual({
        apiKey: 'not-a-real-key',
        model: 'claude-haiku-5-5',
        effort: 'low',
        maxTokens: 2048,
        timeoutMilliseconds: 8_000,
        maxRetries: 1,
        circuitFailureThreshold: 3,
        circuitOpenMilliseconds: 60_000,
      });
    });

    it('trims the key', () => {
      expect(loadConfig({ ANTHROPIC_API_KEY: '  not-a-real-key\n' }).agent?.apiKey).toBe(
        'not-a-real-key',
      );
    });
  });
});

describe('loadEnvFileIfPresent', () => {
  const TEST_VARIABLE_NAME = 'CARRYSPAN_TEST_ENV_VALUE';
  let temporaryDirectory: string;

  // Reflect.deleteProperty because the no-dynamic-delete lint rule forbids `delete process.env[name]`.
  beforeEach(() => {
    temporaryDirectory = mkdtempSync(join(tmpdir(), 'carryspan-env-'));
    Reflect.deleteProperty(process.env, TEST_VARIABLE_NAME);
  });

  afterEach(() => {
    Reflect.deleteProperty(process.env, TEST_VARIABLE_NAME);
    rmSync(temporaryDirectory, { recursive: true, force: true });
  });

  it('loads variables from the file into the environment', () => {
    // Arrange
    const path = join(temporaryDirectory, '.env');
    writeFileSync(path, `${TEST_VARIABLE_NAME}=from-file\n`);

    // Act
    loadEnvFileIfPresent(path);

    // Assert
    expect(process.env[TEST_VARIABLE_NAME]).toBe('from-file');
  });

  it('keeps a variable that is already set', () => {
    const path = join(temporaryDirectory, '.env');
    writeFileSync(path, `${TEST_VARIABLE_NAME}=from-file\n`);
    process.env[TEST_VARIABLE_NAME] = 'from-shell';

    loadEnvFileIfPresent(path);

    expect(process.env[TEST_VARIABLE_NAME]).toBe('from-shell');
  });

  it('does nothing when the file does not exist', () => {
    const missing = join(temporaryDirectory, 'missing.env');

    expect(() => {
      loadEnvFileIfPresent(missing);
    }).not.toThrow();
    expect(process.env[TEST_VARIABLE_NAME]).toBeUndefined();
  });
});
