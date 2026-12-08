import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const SPAWN_TIMEOUT_MILLISECONDS = 15_000;

// Runs the real script with an environment of its own and without the --env-file flag of
// `pnpm eval`, so no .env and no setting in the shell of whoever runs the tests can reach it, and
// a key can never turn this into a call to the real API.
function runEvalsWith(environment: Record<string, string>): {
  status: number | null;
  stdout: string;
  stderr: string;
} {
  const result = spawnSync(process.execPath, ['src/agent/evals/run-goal-mapping-evals.ts'], {
    cwd: REPO_ROOT,
    env: environment,
    encoding: 'utf8',
    timeout: SPAWN_TIMEOUT_MILLISECONDS,
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe('src/agent/evals/run-goal-mapping-evals.ts without an API key', () => {
  it.each([
    ['missing', {}],
    ['empty', { ANTHROPIC_API_KEY: '' }],
    ['blank', { ANTHROPIC_API_KEY: '   ' }],
  ])(
    'exits 1 and says why when the key is %s',
    (_description, environment) => {
      const { status, stdout, stderr } = runEvalsWith(environment);

      expect(status).toBe(1);
      expect(stderr).toMatch(/^ANTHROPIC_API_KEY is not set: .+\n$/);
      expect(stdout).toBe('');
    },
    SPAWN_TIMEOUT_MILLISECONDS,
  );
});
