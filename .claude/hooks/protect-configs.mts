// PreToolUse hook (Write|Edit): block edits to protected config files unless
// the human has created .claude/unlock-configs. Fails closed on unparsable input.
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';

const HOOK = 'protect-configs';
const UNLOCK_FILE = '.claude/unlock-configs';
const PROTECTED_PATTERNS: readonly string[] = [
  'package.json',
  '.gitignore',
  'eslint.config.*',
  'tsconfig*.json',
  '.prettierrc*',
  'prettier.config.*',
  'vite.config.*',
  'svelte.config.*',
  'vitest.config.*',
  'drizzle.config.*',
  '.github/workflows/**',
  '.husky/**',
  '.claude/settings.json',
  '.claude/settings.local.json',
  UNLOCK_FILE,
  '.claude/hooks/**',
  '.claude/agents/**',
  '.claude/skills/**',
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Patterns without a slash match at any depth (gitignore style); patterns with a
// slash are anchored at the project root. Case-insensitive: macOS file systems are.
function globToRegExp(pattern: string): RegExp {
  let source = '';
  for (let i = 0; i < pattern.length; i += 1) {
    const char = pattern.charAt(i);
    if (char === '*') {
      if (pattern.charAt(i + 1) === '*') {
        source += '.*';
        i += 1;
      } else {
        source += '[^/]*';
      }
    } else {
      source += char.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
    }
  }
  const anchor = pattern.includes('/') ? '^' : '(?:^|.*/)';
  return new RegExp(`${anchor}${source}$`, 'i');
}

const MATCHERS: readonly RegExp[] = PROTECTED_PATTERNS.map(globToRegExp);

function main(): number {
  let input: unknown;
  try {
    input = JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    process.stderr.write(`${HOOK}: could not parse hook input as JSON; blocking\n`);
    return 2; // fail closed: exit 1 would let the edit through
  }

  const toolInput = isRecord(input) ? input['tool_input'] : undefined;
  const filePath = isRecord(toolInput) ? toolInput['file_path'] : undefined;
  if (typeof filePath !== 'string' || filePath === '') return 0;

  const projectDir = process.env['CLAUDE_PROJECT_DIR'] || process.cwd();
  const rel = relative(projectDir, resolve(projectDir, filePath)).split(sep).join('/');
  const isOutsideProject = rel === '..' || rel.startsWith('../') || isAbsolute(rel);
  if (rel === '' || isOutsideProject) return 0;

  if (!MATCHERS.some((matcher) => matcher.test(rel))) return 0;
  if (existsSync(resolve(projectDir, UNLOCK_FILE))) return 0;

  process.stderr.write(
    `${HOOK}: ${rel} is protected. Ask the human to create ${UNLOCK_FILE} if this change is intended.\n`,
  );
  return 2;
}

process.exitCode = main();
