import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = fileURLToPath(new URL('../', import.meta.url));
const SPAWN_TIMEOUT_MS = 15_000;
const STACK_FRAME = /\n\s+at /;

// Runs the real entrypoint with an environment of its own, so no .env and no setting in the
// shell of whoever runs the tests changes the result. Every case here fails before the server
// listens.
function startServerWith(environment: Record<string, string>): {
  status: number | null;
  stderr: string;
} {
  const result = spawnSync(process.execPath, ['src/server.ts'], {
    cwd: REPO_ROOT,
    env: environment,
    encoding: 'utf8',
    timeout: SPAWN_TIMEOUT_MS,
  });
  return { status: result.status, stderr: result.stderr };
}

describe('src/server.ts start-up failure', () => {
  it(
    'prints only the message of a configuration error and exits 1',
    () => {
      const { status, stderr } = startServerWith({ PORT: '70000' });

      expect(status).toBe(1);
      // One line only: the dot does not match a newline, so a stack frame would fail this.
      expect(stderr).toMatch(/^Invalid configuration: PORT: .+\n$/);
    },
    SPAWN_TIMEOUT_MS,
  );

  it(
    'prints the stack of an unexpected error and exits 1',
    () => {
      const { status, stderr } = startServerWith({
        DB_PATH: '/carryspan-no-such-directory/carryspan.db',
      });

      expect(status).toBe(1);
      // inspect starts with the name of the error class, and the stack follows the message.
      expect(stderr).toMatch(/^\w*Error: /);
      expect(stderr).toMatch(STACK_FRAME);
    },
    SPAWN_TIMEOUT_MS,
  );
});
