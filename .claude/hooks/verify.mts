// Stop hook: when the working tree is dirty, run `pnpm typecheck` then
// `pnpm test`. A failure keeps Claude working (exit 2) for up to MAX_ROUNDS
// rounds, then stops for the human.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const HOOK = 'verify';
const MAX_ROUNDS = 2;
const TAIL_LINES = 60;
// Two scripts at 50 s each fit inside the 120 s Stop-hook timeout in settings.json.
const COMMAND_TIMEOUT_MS = 50_000;
const MAX_BUFFER_BYTES = 64 * 1024 * 1024;
const SCRIPTS = ['typecheck', 'test'] as const;
const SECRET_ENV_VARS: ReadonlySet<string> = new Set(['ANTHROPIC_API_KEY']);

interface Failure {
  readonly command: string;
  readonly output: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTreeDirty(cwd: string): boolean {
  const result = spawnSync('git', ['status', '--porcelain'], { cwd, encoding: 'utf8', shell: false });
  if (result.error !== undefined || result.status !== 0) return true; // unknown state: verify anyway
  return (result.stdout ?? '').trim() !== '';
}

// "none": nothing to verify (no package.json, or no typecheck/test script). "ok": run them.
function readScripts(projectDir: string): Failure | 'none' | 'ok' {
  const packagePath = join(projectDir, 'package.json');
  if (!existsSync(packagePath)) return 'none';
  try {
    const pkg: unknown = JSON.parse(readFileSync(packagePath, 'utf8'));
    const scripts = isRecord(pkg) ? pkg['scripts'] : undefined;
    const hasAll = isRecord(scripts) && SCRIPTS.every((name) => typeof scripts[name] === 'string');
    return hasAll ? 'ok' : 'none';
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { command: 'package.json', output: `package.json could not be parsed: ${reason}` };
  }
}

function describeSpawnError(error: Error): string {
  const isTimeout = 'code' in error && error.code === 'ETIMEDOUT';
  return isTimeout ? `timed out after ${COMMAND_TIMEOUT_MS / 1000}s` : error.message;
}

function runScripts(projectDir: string): Failure | undefined {
  // Never hand secrets to the project's scripts: `pnpm test` must work without a key.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !SECRET_ENV_VARS.has(name)),
  );
  for (const script of SCRIPTS) {
    const result = spawnSync('pnpm', [script], {
      cwd: projectDir,
      encoding: 'utf8',
      env,
      shell: false,
      timeout: COMMAND_TIMEOUT_MS,
      maxBuffer: MAX_BUFFER_BYTES,
    });
    const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
    if (result.error !== undefined) {
      return { command: `pnpm ${script}`, output: `${describeSpawnError(result.error)}\n${output}` };
    }
    if (result.status !== 0) return { command: `pnpm ${script}`, output };
  }
  return undefined;
}

function readAttempts(attemptsFile: string): number {
  if (!existsSync(attemptsFile)) return 0;
  const parsed = Number.parseInt(readFileSync(attemptsFile, 'utf8').trim(), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function lastLines(text: string, count: number): string {
  return text.trimEnd().split('\n').slice(-count).join('\n');
}

function main(): number {
  try {
    readFileSync(0); // the Stop payload carries nothing this hook needs
  } catch {
    // stdin may be closed or a TTY; the input is unused either way
  }

  const projectDir = process.env['CLAUDE_PROJECT_DIR'] || process.cwd();
  const attemptsFile = join(projectDir, '.claude', '.verify-attempts');

  if (!isTreeDirty(projectDir)) return 0;

  const scripts = readScripts(projectDir);
  if (scripts === 'none') return 0;

  const failure = scripts === 'ok' ? runScripts(projectDir) : scripts;
  if (failure === undefined) {
    rmSync(attemptsFile, { force: true });
    return 0;
  }

  const round = readAttempts(attemptsFile) + 1;
  if (round > MAX_ROUNDS) {
    rmSync(attemptsFile, { force: true });
    process.stderr.write(`${HOOK}: still failing after ${MAX_ROUNDS} rounds; stopping for the human\n`);
    return 0;
  }

  mkdirSync(dirname(attemptsFile), { recursive: true });
  writeFileSync(attemptsFile, String(round));
  process.stderr.write(
    `${HOOK}: ${failure.command} failed (round ${round} of ${MAX_ROUNDS})\n${lastLines(failure.output, TAIL_LINES)}\n`,
  );
  return 2;
}

process.exitCode = main();
