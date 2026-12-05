// PreToolUse hook (Bash, git commands only): block history rewrites, force
// pushes, force-adds and staging of .env files. Fails closed on unparsable
// input. Not a shell parser: a separator inside quotes still splits the
// command, which can only cause false positives.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

const HOOK = 'guard-git';
const SEGMENT_SEPARATOR = /&&|\|\||;|\||\n/;
const ENV_ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
const ENV_FILE = /^\.env(\..+)?$/;
const ENV_EXAMPLE = '.env.example';
const SHORT_FLAGS_WITH_F = /^-[A-Za-z]*f[A-Za-z]*$/; // -f, -fA, -uf ...
const MAX_SEGMENT_CHARS = 200;
const GLOBAL_OPTIONS_WITH_ARG: ReadonlySet<string> = new Set([
  '-C',
  '-c',
  '--git-dir',
  '--work-tree',
  '--namespace',
]);
// `git commit` options whose next token is free text, never a flag.
const COMMIT_VALUE_OPTIONS: ReadonlySet<string> = new Set([
  '-m',
  '--message',
  '-F',
  '--file',
  '--trailer',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function tokenize(segment: string): string[] {
  return segment
    .trim()
    .split(/\s+/)
    .map((token) => token.replace(/["']/g, ''))
    .filter((token) => token !== '');
}

function pushReason(args: readonly string[]): string | undefined {
  for (const arg of args) {
    if (arg === '--force' || arg.startsWith('--force-with-lease') || SHORT_FLAGS_WITH_F.test(arg)) {
      return 'force push is not allowed';
    }
    if (/^\+\S/.test(arg)) return 'force push (+refspec) is not allowed';
  }
  return undefined;
}

function pullReason(args: readonly string[]): string | undefined {
  const rebases = args.some(
    (arg) => arg === '--rebase' || arg === '-r' || (arg.startsWith('--rebase=') && arg !== '--rebase=false'),
  );
  return rebases ? 'pull --rebase rewrites history' : undefined;
}

function commitReason(args: readonly string[]): string | undefined {
  for (let i = 0; i < args.length; i += 1) {
    const arg = args.at(i);
    if (arg === undefined) continue;
    if (COMMIT_VALUE_OPTIONS.has(arg) || /^-[A-Za-z]*m$/.test(arg)) {
      i += 1; // skip the free-text value
    } else if (arg === '--amend') {
      return 'commit --amend rewrites history';
    }
  }
  return undefined;
}

function addReason(args: readonly string[]): string | undefined {
  for (const arg of args) {
    if (arg === '--force' || SHORT_FLAGS_WITH_F.test(arg)) {
      return 'git add --force can stage ignored files such as .env';
    }
    if (arg.startsWith('-')) continue;
    const name = basename(arg);
    if (ENV_FILE.test(name) && name !== ENV_EXAMPLE) {
      return `staging ${name} is not allowed (only ${ENV_EXAMPLE})`;
    }
  }
  return undefined;
}

function reasonToBlock(tokens: readonly string[]): string | undefined {
  let index = 0;
  while (index < tokens.length && ENV_ASSIGNMENT.test(tokens.at(index) ?? '')) index += 1;
  const executable = tokens.at(index);
  if (executable === undefined || basename(executable) !== 'git') return undefined;

  index += 1;
  while ((tokens.at(index) ?? '').startsWith('-')) {
    index += GLOBAL_OPTIONS_WITH_ARG.has(tokens.at(index) ?? '') ? 2 : 1;
  }
  const subcommand = tokens.at(index);
  const args = tokens.slice(index + 1);

  switch (subcommand) {
    case 'push':
      return pushReason(args);
    case 'pull':
      return pullReason(args);
    case 'rebase':
      return 'rebase rewrites history';
    case 'reset':
      return args.includes('--hard') ? 'reset --hard discards work' : undefined;
    case 'filter-branch':
    case 'filter-repo':
      return `${subcommand} rewrites history`;
    case 'commit':
      return commitReason(args);
    case 'add':
    case 'stage':
      return addReason(args);
    default:
      return undefined;
  }
}

function main(): number {
  let input: unknown;
  try {
    input = JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    process.stderr.write(`${HOOK}: could not parse hook input as JSON; blocking\n`);
    return 2; // fail closed: exit 1 would let the command through
  }

  const toolInput = isRecord(input) ? input['tool_input'] : undefined;
  const command = isRecord(toolInput) ? toolInput['command'] : undefined;
  if (typeof command !== 'string') return 0;

  for (const segment of command.split(SEGMENT_SEPARATOR)) {
    const reason = reasonToBlock(tokenize(segment));
    if (reason !== undefined) {
      process.stderr.write(`${HOOK}: ${reason} (${segment.trim().slice(0, MAX_SEGMENT_CHARS)})\n`);
      return 2;
    }
  }
  return 0;
}

process.exitCode = main();
