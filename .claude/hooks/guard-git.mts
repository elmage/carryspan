// PreToolUse hook (Bash, git commands only): block history rewrites, force
// pushes, force-adds, staging of .env files and commits that skip the
// pre-commit hook (--no-verify, -n). Fails closed on unparsable input.
// Not a shell: it reads quotes, backslashes and comments and splits on `&`,
// `|`, `;`, parentheses, backticks and newlines outside quotes, but it does not
// expand variables, aliases or heredocs, or run `bash -c`. The limits are
// listed in docs/agent-setup.md, section 5.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

const HOOK = 'guard-git';
const SEGMENT_SEPARATORS: ReadonlySet<string> = new Set(['&', '|', ';', '\n', '(', ')', '`']);
const ENV_ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
const ENV_FILE = /^\.env(\..+)?$/;
const ENV_EXAMPLE = '.env.example';
const SHORT_FLAGS_WITH_F = /^-[A-Za-z]*f[A-Za-z]*$/; // -f, -fA, -uf ...
const SHORT_FLAG_GROUP = /^-[A-Za-z]+$/;
const GROUPING_PREFIX = /^[{!]+/;
const REDIRECTION = /^\d*[<>&]/; // >/dev/null, 2>&1, &>file
const BARE_REDIRECTION = /^\d*(?:>>?|<|&>>?)$/; // the target is the next word
const MAX_SEGMENT_CHARS = 200;
// Shell keywords that can precede a command.
const CONTROL_WORDS: ReadonlySet<string> = new Set([
  'if',
  'then',
  'elif',
  'else',
  'while',
  'until',
  'do',
]);
// Words that run another command. Whatever sits between one of them and the
// next `git` word is their own flags and values.
const WRAPPERS: ReadonlySet<string> = new Set([
  'env',
  'command',
  'exec',
  'time',
  'nohup',
  'timeout',
  'sudo',
  'nice',
  'xargs',
]);
const GLOBAL_OPTIONS_WITH_ARG: ReadonlySet<string> = new Set([
  '-C',
  '-c',
  '--git-dir',
  '--work-tree',
  '--namespace',
  '--config-env',
  '--super-prefix',
  '--attr-source',
]);
// `git commit` long options whose next word is free text, never a flag.
const COMMIT_VALUE_OPTIONS: ReadonlySet<string> = new Set([
  '--message',
  '--file',
  '--trailer',
  '--author',
  '--date',
  '--template',
  '--reuse-message',
  '--reedit-message',
  '--fixup',
  '--squash',
  '--cleanup',
]);
// Short options that take a value: the rest of the group, or the next word when
// the option ends the group. -S and -u take an attached value only.
const SHORT_VALUE_LETTERS = 'mFCct';
const SHORT_ATTACHED_VALUE_LETTERS = 'Su';
const NO_VERIFY = '--no-verify';
const MIN_NO_VERIFY_LENGTH = '--no-veri'.length; // shorter prefixes clash with --no-verbose
const SKIPS_HOOKS_REASON = 'commit --no-verify (or -n) skips the pre-commit hook (gitleaks, lint)';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Reads a quoted string that starts at `start`. Undefined when it never closes.
function readQuoted(text: string, start: number): { value: string; end: number } | undefined {
  const quote = text.charAt(start);
  let value = '';
  for (let i = start + 1; i < text.length; i += 1) {
    const char = text.charAt(i);
    const next = text.charAt(i + 1);
    if (char === quote) return { value, end: i };
    if (quote === '"' && char === '\\' && next !== '' && '"\\$`'.includes(next)) {
      value += next;
      i += 1;
    } else {
      value += char;
    }
  }
  return undefined;
}

// `&` separates commands, except inside a redirection (2>&1, >&2, &>file).
function isSeparator(text: string, index: number): boolean {
  const char = text.charAt(index);
  if (!SEGMENT_SEPARATORS.has(char)) return false;
  if (char !== '&') return true;
  const previous = text.charAt(index - 1);
  return previous !== '>' && previous !== '<' && text.charAt(index + 1) !== '>';
}

// Splits a command into segments of words. Quoted text is one word, a backslash
// escapes the next character, `#` starts a comment, and separators inside quotes
// do not split. Undefined when a quote never closes (a real shell rejects it too).
function parseSegments(command: string): string[][] | undefined {
  const text = command.replace(/\\\r?\n/g, '');
  const segments: string[][] = [];
  let words: string[] = [];
  let word = '';
  let inWord = false;

  const endWord = (): void => {
    if (inWord) words.push(word);
    word = '';
    inWord = false;
  };
  const endSegment = (): void => {
    endWord();
    if (words.length > 0) segments.push(words);
    words = [];
  };

  for (let i = 0; i < text.length; i += 1) {
    const char = text.charAt(i);
    if (char === "'" || char === '"') {
      const quoted = readQuoted(text, i);
      if (quoted === undefined) return undefined;
      word += quoted.value;
      inWord = true;
      i = quoted.end;
    } else if (char === '$' && text.charAt(i + 1) === "'") {
      continue; // $'...' (ANSI-C quoting): read it as '...'
    } else if (char === '\\') {
      word += text.charAt(i + 1);
      inWord = true;
      i += 1;
    } else if (char === '#' && !inWord) {
      const newline = text.indexOf('\n', i);
      i = newline === -1 ? text.length : newline - 1;
    } else if (isSeparator(text, i)) {
      endSegment();
    } else if (/\s/.test(char)) {
      endWord();
    } else {
      word += char;
      inWord = true;
    }
  }
  endSegment();
  return segments;
}

// Drops leading `{` and `!` so `{ git ...; }` and `! git ...` are seen as git.
function withoutGrouping(words: readonly string[]): string[] {
  const rest = [...words];
  while (rest.length > 0) {
    const first = (rest.at(0) ?? '').replace(GROUPING_PREFIX, '');
    if (first !== '') {
      rest[0] = first;
      break;
    }
    rest.shift();
  }
  return rest;
}

// Index of the `git` word, looking through env assignments, redirections, shell
// keywords and wrappers. -1 when the segment does not run git.
function findGitIndex(words: readonly string[]): number {
  let afterWrapper = false;
  let index = 0;
  while (index < words.length) {
    const word = words.at(index) ?? '';
    if (basename(word) === 'git') return index;
    if (BARE_REDIRECTION.test(word)) {
      index += 2;
    } else if (REDIRECTION.test(word) || ENV_ASSIGNMENT.test(word) || CONTROL_WORDS.has(word)) {
      index += 1;
    } else if (WRAPPERS.has(word)) {
      afterWrapper = true;
      index += 1;
    } else if (afterWrapper) {
      index += 1; // a wrapper's own flag or value
    } else {
      return -1;
    }
  }
  return -1;
}

// --no-verify, or an unambiguous abbreviation of it (--no-veri, --no-verif).
function isNoVerify(arg: string): boolean {
  return arg.length >= MIN_NO_VERIFY_LENGTH && NO_VERIFY.startsWith(arg);
}

// Reads a short flag group left to right: -n skips the hooks, and a value letter
// ends the scan (the rest of the group is its value, or the next word if it is last).
function readShortGroup(arg: string): { skipsHooks: boolean; consumesNext: boolean } {
  const letters = [...arg.slice(1)];
  for (const [index, letter] of letters.entries()) {
    if (letter === 'n') return { skipsHooks: true, consumesNext: false };
    if (SHORT_VALUE_LETTERS.includes(letter)) {
      return { skipsHooks: false, consumesNext: index === letters.length - 1 };
    }
    if (SHORT_ATTACHED_VALUE_LETTERS.includes(letter)) {
      return { skipsHooks: false, consumesNext: false };
    }
  }
  return { skipsHooks: false, consumesNext: false };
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
    (arg) =>
      arg === '--rebase' || arg === '-r' || (arg.startsWith('--rebase=') && arg !== '--rebase=false'),
  );
  return rebases ? 'pull --rebase rewrites history' : undefined;
}

function commitReason(args: readonly string[]): string | undefined {
  for (let i = 0; i < args.length; i += 1) {
    const arg = args.at(i);
    if (arg === undefined || arg === '--') break; // pathspecs follow `--`
    if (arg === '--amend') return 'commit --amend rewrites history';
    if (isNoVerify(arg)) return SKIPS_HOOKS_REASON;
    if (COMMIT_VALUE_OPTIONS.has(arg)) {
      i += 1; // skip the free-text value
    } else if (SHORT_FLAG_GROUP.test(arg)) {
      const group = readShortGroup(arg);
      if (group.skipsHooks) return SKIPS_HOOKS_REASON;
      if (group.consumesNext) i += 1;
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

function reasonToBlock(segment: readonly string[]): string | undefined {
  const words = withoutGrouping(segment);
  let index = findGitIndex(words);
  if (index < 0) return undefined;

  index += 1;
  while ((words.at(index) ?? '').startsWith('-')) {
    index += GLOBAL_OPTIONS_WITH_ARG.has(words.at(index) ?? '') ? 2 : 1;
  }
  const subcommand = words.at(index);
  const args = words.slice(index + 1);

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

  const segments = parseSegments(command);
  if (segments === undefined) {
    process.stderr.write(`${HOOK}: unterminated quote in the command; blocking\n`);
    return 2;
  }
  for (const segment of segments) {
    const reason = reasonToBlock(segment);
    if (reason !== undefined) {
      process.stderr.write(`${HOOK}: ${reason} (${segment.join(' ').slice(0, MAX_SEGMENT_CHARS)})\n`);
      return 2;
    }
  }
  return 0;
}

process.exitCode = main();
