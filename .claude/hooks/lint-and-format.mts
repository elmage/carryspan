// PostToolUse hook (Write|Edit): format the edited file with Prettier and lint
// it with ESLint. Exit 2 shows the problem to Claude. Does nothing until the
// project is scaffolded (no node_modules/.bin/prettier).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { extname, isAbsolute, join, relative, resolve, sep } from 'node:path';

const HOOK = 'lint-and-format';
const MAX_OUTPUT_CHARS = 4000;
const TOOL_TIMEOUT_MS = 20_000;
const SKIPPED_DIRS: ReadonlySet<string> = new Set(['node_modules', 'dist', '.claude']);
const PRETTIER_EXTENSIONS: ReadonlySet<string> = new Set([
  '.ts', '.mts', '.cts', '.js', '.mjs', '.json', '.md', '.svelte', '.yml', '.yaml',
]);
const ESLINT_EXTENSIONS: ReadonlySet<string> = new Set(['.ts', '.mts', '.cts', '.svelte']);

interface ToolResult {
  readonly ok: boolean;
  readonly output: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function runTool(bin: string, args: readonly string[], cwd: string): ToolResult {
  const result = spawnSync(bin, [...args], {
    cwd,
    encoding: 'utf8',
    shell: false,
    timeout: TOOL_TIMEOUT_MS,
  });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim();
  if (result.error !== undefined) {
    return { ok: false, output: `${result.error.message}\n${output}`.trim() };
  }
  return { ok: result.status === 0, output };
}

function report(rel: string, tool: string, output: string): number {
  const header = `${HOOK}: ${tool} reported problems in ${rel}\n`;
  const room = Math.max(0, MAX_OUTPUT_CHARS - header.length - 1); // -1: trailing newline
  process.stderr.write(`${header}${output.slice(0, room)}\n`);
  return 2;
}

function main(): number {
  let input: unknown;
  try {
    input = JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    process.stderr.write(`${HOOK}: could not parse hook input as JSON\n`);
    return 1;
  }

  const toolInput = isRecord(input) ? input['tool_input'] : undefined;
  const filePath = isRecord(toolInput) ? toolInput['file_path'] : undefined;
  if (typeof filePath !== 'string' || filePath === '') return 0;

  const projectDir = process.env['CLAUDE_PROJECT_DIR'] || process.cwd();
  const prettierBin = join(projectDir, 'node_modules', '.bin', 'prettier');
  if (!existsSync(prettierBin)) return 0; // not scaffolded yet

  const abs = resolve(projectDir, filePath);
  const rel = relative(projectDir, abs).split(sep).join('/');
  const isOutsideProject = rel === '..' || rel.startsWith('../') || isAbsolute(rel);
  if (rel === '' || isOutsideProject) return 0;
  if (rel.split('/').slice(0, -1).some((dir) => SKIPPED_DIRS.has(dir))) return 0; // any depth
  if (!existsSync(abs)) return 0;

  const extension = extname(abs).toLowerCase();
  if (!PRETTIER_EXTENSIONS.has(extension)) return 0;

  // --ignore-unknown: no parser (e.g. .svelte before the plugin is set up) is not an error.
  const prettier = runTool(prettierBin, ['--write', '--ignore-unknown', abs], projectDir);
  if (!prettier.ok) return report(rel, 'prettier', prettier.output);

  const eslintBin = join(projectDir, 'node_modules', '.bin', 'eslint');
  if (!ESLINT_EXTENSIONS.has(extension) || !existsSync(eslintBin)) return 0;

  const eslint = runTool(eslintBin, ['--fix', abs], projectDir);
  return eslint.ok ? 0 : report(rel, 'eslint', eslint.output);
}

process.exitCode = main();
