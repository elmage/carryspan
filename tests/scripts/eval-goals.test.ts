import { describe, expect, it } from 'vitest';

import { runScriptWith, SCRIPT_TIMEOUT_MILLISECONDS } from '../support/run-script.ts';

describe('scripts/eval-goals.ts without an API key', () => {
  it.each([
    ['missing', {}],
    ['empty', { ANTHROPIC_API_KEY: '' }],
    ['blank', { ANTHROPIC_API_KEY: '   ' }],
  ])(
    'exits 1 and says why when the key is %s',
    (_description, environment) => {
      const { status, stdout, stderr } = runScriptWith('scripts/eval-goals.ts', environment);

      expect(status).toBe(1);
      expect(stderr).toMatch(/^ANTHROPIC_API_KEY is not set: .+\n$/);
      expect(stdout).toBe('');
    },
    SCRIPT_TIMEOUT_MILLISECONDS,
  );
});

describe('scripts/eval-goals.ts with an argument', () => {
  it(
    'exits 2 and prints the usage, not the missing key, when the argument is unknown',
    () => {
      const { status, stdout, stderr } = runScriptWith('scripts/eval-goals.ts', {}, ['nonsense']);

      expect(status).toBe(2);
      expect(stderr).toMatch(/^Unknown argument "nonsense"\. Usage: .+ \[holdout\]\n$/);
      expect(stdout).toBe('');
    },
    SCRIPT_TIMEOUT_MILLISECONDS,
  );

  // A guard: it fails if a later change refuses holdout.
  it(
    'accepts the argument holdout and then stops for lack of a key',
    () => {
      const { status, stdout, stderr } = runScriptWith('scripts/eval-goals.ts', {}, ['holdout']);

      expect(status).toBe(1);
      expect(stderr).toMatch(/^ANTHROPIC_API_KEY is not set: .+\n$/);
      expect(stdout).toBe('');
    },
    SCRIPT_TIMEOUT_MILLISECONDS,
  );
});
