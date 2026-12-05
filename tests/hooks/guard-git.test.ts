import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const HOOK = join(import.meta.dirname, '../../.claude/hooks/guard-git.mts');

interface GuardResult {
  readonly status: number | null;
  readonly stderr: string;
}

type Case = readonly [label: string, command: string];

function runGuard(stdin: string): GuardResult {
  const result = spawnSync(process.execPath, [HOOK], { input: stdin, encoding: 'utf8' });
  return { status: result.status, stderr: result.stderr };
}

const guard = (command: string): GuardResult =>
  runGuard(JSON.stringify({ tool_input: { command } }));

const SKIP_HOOKS_BLOCKED = [
  'git commit --no-verify -m x',
  'git commit -m x --no-verify',
  'git commit -n -m x',
  'git commit -nm x',
  'git commit -an -m x',
  'git commit -m x -n',
  'git commit --no-veri -m x',
  'git commit --no-verif -m x',
  'git add . && git commit --no-verify -m x',
  'git -c user.name=x commit --no-verify',
  'FOO=1 git commit -n',
] as const;

// Shapes a hook that splits on raw text would miss.
const BYPASS_SHAPES: readonly Case[] = [
  ['a backslash-newline continuation', 'git commit -m x \\\n--no-verify'],
  ['a newline inside the quoted message', 'git commit -m "subject\n\nbody" -n'],
  ['a separator inside quotes', 'git commit -m "a; b" --no-verify'],
  ['a short group whose last letter takes a value', 'git commit -Fm --no-verify'],
  ['another value letter in the group', 'git commit -Cm --no-verify'],
  ['a quoted env assignment with a space', 'A="b c" git commit -n'],
  ['a single & separator', 'git status & git commit -n'],
  ['a subshell', '(git commit -n)'],
  ['a brace group', '{ git commit -n; }'],
  ['a command substitution', 'echo $(git commit -n)'],
  ['backticks', 'echo `git commit -n`'],
  ['an env wrapper', 'env git commit -n'],
  ['an env wrapper with a flag', 'env -i git commit -n'],
  ['a backslash-escaped flag', 'git commit \\-n'],
  ['a full path to git', '/usr/bin/git commit --no-verify'],
  ['a redirection before the flag', 'git commit -m x 2>&1 -n'],
  ['a force push after 2>&1', 'git push origin main 2>&1 --force'],
  ['a hard reset after 2>&1', 'git reset 2>&1 --hard'],
  ['an &> redirection', 'git commit &>/dev/null --amend'],
  ['a redirection before the command', '2>&1 git commit -n'],
  ['an attached redirection target', '>/dev/null git commit -n'],
  ['a spaced redirection target', '> /dev/null git commit -n'],
  ['an if block', 'if true; then git commit -n; fi'],
  ['a for loop', 'for f in a; do git commit -n; done'],
  ['a wrapper flag with a value', 'env -u HOME git commit -n'],
  ['timeout', 'timeout 5 git commit -n'],
  ['xargs', 'echo x | xargs git commit -n'],
  ['a global option with a value', 'git --attr-source HEAD commit -n'],
  ['an ANSI-C quoted flag', "git commit -m x $'-n'"],
  ['a comment holding an apostrophe', "echo ok # don't\ngit commit -n"],
  ['a continuation inside a word', 'git com\\\nmit -n'],
];

const SKIP_HOOKS_ALLOWED = [
  'git commit -m x',
  'git commit -am x',
  'git commit --no-edit',
  'git commit -mnote',
  'git commit -m x --trailer "Decision: D4"',
  'git commit -m x -- -n',
  'git log -n 5',
  'git push -n origin main',
  'git add -n .',
  'git status',
  'git commit -m x 2>&1',
  'git push origin main 2>&1 | tail',
  'git add "src/.env.example"',
] as const;

// Quoted text is one word, so flag-like words inside a message are not flags.
const QUOTED_TEXT_ALLOWED: readonly Case[] = [
  ['--no-verify in a quoted subject', 'git commit -m "feat: block --no-verify in guard-git"'],
  ['-n in a quoted subject', 'git commit -m "docs: why -n is banned"'],
  ['--amend in a quoted subject', 'git commit -m "docs: why --amend is banned"'],
  ['separators in a quoted subject', 'git commit -m "fix: handle a; b && c | d"'],
  [
    'a multi-line message with a trailer',
    'git commit -m "subject\n\nbody" --trailer "Decision: D4"',
  ],
  ['a trailing comment', 'git commit -m x # not a flag -n'],
];

// The parser changed, so the older protections get a regression check too.
const PROTECTIONS_BLOCKED = [
  'git push --force',
  'git push -fu origin main',
  'git push origin +main',
  'git pull --rebase',
  'git rebase main',
  'git reset --hard',
  'git commit --amend',
  'git add -f .',
  'git add .env',
  'git add "src/.env.local"',
] as const;

const PROTECTIONS_ALLOWED = [
  'git push origin main',
  'git pull --rebase=false',
  'git reset HEAD~1',
  'git add .env.example',
  'git add src',
] as const;

describe('guard-git: skipping the pre-commit hook', () => {
  it.each(SKIP_HOOKS_BLOCKED)('blocks %s', (command) => {
    const { status, stderr } = guard(command);

    expect(status).toBe(2);
    expect(stderr).toMatch(/^guard-git: .*skips the pre-commit hook/);
  });

  it.each(BYPASS_SHAPES)('blocks it behind %s', (_label, command) => {
    expect(guard(command).status).toBe(2);
  });

  it.each(SKIP_HOOKS_ALLOWED)('allows %s', (command) => {
    expect(guard(command).status).toBe(0);
  });

  it.each(QUOTED_TEXT_ALLOWED)('allows %s', (_label, command) => {
    expect(guard(command).status).toBe(0);
  });

  it('fails closed on input that is not JSON', () => {
    expect(runGuard('not json').status).toBe(2);
  });

  it('fails closed on a quote that never closes', () => {
    const { status, stderr } = guard('git commit -m "unterminated');

    expect(status).toBe(2);
    expect(stderr).toMatch(/unterminated quote/);
  });
});

describe('guard-git: existing protections', () => {
  it.each(PROTECTIONS_BLOCKED)('blocks %s', (command) => {
    expect(guard(command).status).toBe(2);
  });

  it.each(PROTECTIONS_ALLOWED)('allows %s', (command) => {
    expect(guard(command).status).toBe(0);
  });
});
