import { describe, expect, it } from 'vitest';

import { ConfigError, DEFAULT_DB_PATH, loadConfig } from '../src/config.ts';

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
});
