import { describe, expect, it } from 'vitest';

import { runScriptWith, SCRIPT_TIMEOUT_MILLISECONDS } from '../../support/run-script.ts';

describe('src/agent/evals/run-goal-mapping-evals.ts without an API key', () => {
  it.each([
    ['missing', {}],
    ['empty', { ANTHROPIC_API_KEY: '' }],
    ['blank', { ANTHROPIC_API_KEY: '   ' }],
  ])(
    'exits 1 and says why when the key is %s',
    (_description, environment) => {
      const { status, stdout, stderr } = runScriptWith(
        'src/agent/evals/run-goal-mapping-evals.ts',
        environment,
      );

      expect(status).toBe(1);
      expect(stderr).toMatch(/^ANTHROPIC_API_KEY is not set: .+\n$/);
      expect(stdout).toBe('');
    },
    SCRIPT_TIMEOUT_MILLISECONDS,
  );
});
