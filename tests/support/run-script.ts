import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));

// A test that spawns a script must also give vitest a timeout at least this long.
export const SCRIPT_TIMEOUT_MILLISECONDS = 15_000;

export interface ScriptRun {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

// Runs the real script with an environment of its own and without an --env-file flag, so no .env
// and no setting in the shell of whoever runs the tests can reach it, and a key can never turn a
// test into a call to the real API.
export function runScriptWith(
  scriptPath: string,
  environment: Record<string, string>,
  scriptArguments: readonly string[] = [],
): ScriptRun {
  const result = spawnSync(process.execPath, [scriptPath, ...scriptArguments], {
    cwd: REPO_ROOT,
    env: environment,
    encoding: 'utf8',
    timeout: SCRIPT_TIMEOUT_MILLISECONDS,
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}
