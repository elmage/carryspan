# Agent setup spec

Task for Claude Code: create the coding-agent configuration below. Plan first and wait for approval. This task writes configuration only.

## Scope

- In scope: the 11 files in the table below.
- Out of scope: application code, `package.json`, dependencies, CI. They come in the scaffold task.
- Do not read `.env` or print environment variables.
- Files marked "verbatim" are written exactly as given. Hook scripts follow their behavior specs: small, dependency-free TypeScript ESM.
- Write `.claude/settings.json` last, after the hook scripts exist, so no hook ever points at a missing file.

| #   | Path                                   | How           |
| --- | -------------------------------------- | ------------- |
| 1   | `AGENTS.md`                            | Verbatim      |
| 2   | `CLAUDE.md`                            | Verbatim      |
| 3   | `.claude/settings.json`                | Verbatim      |
| 4   | `.claude/hooks/protect-configs.mts`    | Behavior spec |
| 5   | `.claude/hooks/guard-git.mts`          | Behavior spec |
| 6   | `.claude/hooks/lint-and-format.mts`    | Behavior spec |
| 7   | `.claude/hooks/verify.mts`             | Behavior spec |
| 8   | `.claude/agents/idiom-reviewer.md`     | Verbatim      |
| 9   | `.claude/agents/failure-auditor.md`    | Verbatim      |
| 10  | `.claude/skills/decision-log/SKILL.md` | Verbatim      |
| 11  | `.claude/skills/llm-call/SKILL.md`     | Verbatim      |

## 1. AGENTS.md (verbatim)

```markdown
# Carryspan: personal learning paths from a skill graph

TypeScript on Node.js 26. Fastify 5, Zod 4, SQLite (Drizzle + better-sqlite3), Vitest, thin Svelte 5 UI (Vite, static build served by Fastify).
Claude API through @anthropic-ai/sdk. The app must work with no API key: every LLM feature has a deterministic fallback.
Challenge brief: docs/brief.md.

## Commands

- pnpm dev: API + UI with reload (pnpm dev:api and pnpm dev:web run them separately)
- pnpm build: build the UI into web/dist, which the API serves; restart the API after each build
- pnpm test: unit and HTTP tests (vitest run), no network, no API key
- pnpm typecheck: tsc --noEmit, plus svelte-check --fail-on-warnings for web/
- pnpm lint: eslint + prettier --check
- pnpm eval: goal-mapping evals against the real API (needs .env; the human runs it)

## Architecture

- src/domain: pure functions. No I/O, no SDK imports. Read docs/domain.md before changing gap or ordering rules.
- src/agent: the only place that imports the Anthropic SDK. Every call goes through the PlannerAgent port and has a fallback. Read docs/agent.md first.
- src/db: Drizzle schema, migrations, repositories.
- src/http: thin Fastify routes; Zod schemas are the contract. API JSON is camelCase.
- web/: Svelte 5 UI. It talks to the service only through the HTTP API: no SvelteKit server, no business logic in the UI.
- data/skills.json is read-only input from the kit. Extra prerequisite edges live in data/skill-overlay.json.

## Conventions

- ESM, named exports, kebab-case file names, no default exports. Exception: Svelte components in web/ are PascalCase .svelte files, imported as defaults.
- TypeScript everywhere the tool allows: .ts, .mts, .cts, and `<script lang="ts">` in .svelte files.
- Strict types: no any; no non-null assertion without a comment saying why.
- Services throw typed errors; one Fastify error handler maps them to responses.
- Tests live in tests/ mirroring src/. Domain logic is written test-first.
- An LLM feature ships with: Zod schema, validator, fallback, fault-injection test, one log line.
- web/ runs Svelte 5 in forced runes mode (compilerOptions.runes: true in svelte.config.ts). Svelte 4 syntax (export let, $:, on:click) fails pnpm typecheck.
- Names say what a thing is or does; no abbreviations. Small functions with one job.
- Comments explain why, never what: non-obvious decisions, constraints, workarounds. No comments that restate the code, no commented-out code.

## Decision log

- Every real decision gets an entry in .worklog/README.md (the human runs /decision-log), in the same commit as the first code that carries it out, or earlier.
- Every commit that carries a decision out ends with one trailer per decision, for example: Decision: D7

## Do not

- Read .env or print environment variables. No secrets in code, logs, fixtures, the DB or commit messages.
- Edit package.json, .gitignore, lint, TypeScript, Prettier, Vite, Svelte, Vitest, Drizzle, CI or .claude config without asking. A hook enforces this.
- Add or install dependencies yourself. Name the packages and the human installs them.
- Rewrite git history: no rebase, no amend, no force-push.
- Use tool_choice any/tool, or temperature/top_p/top_k, with Claude Sonnet 5.5 or Opus 5.5: both return 400.
```

## 2. CLAUDE.md (verbatim)

```markdown
@AGENTS.md

## Claude Code workflow

- At session start, read HANDOFF.md if it exists.
- Start multi-file work in plan mode and wait for my approval.
- One task per session. Before ending, update HANDOFF.md (gitignored): goal, done, open, next.
- Before each commit, run the idiom-reviewer subagent on the staged diff and fix what it finds.
- After any change under src/agent, run the failure-auditor subagent.
- Commit with: git commit -m "<subject>" --trailer "Decision: Dn" (one --trailer per decision). Nothing goes after the trailers.
- I run pnpm install, pnpm add and git push myself. Ask me when you need them.
```

## 3. .claude/settings.json (verbatim)

`attribution.commit` is empty so Claude Code adds no Co-Authored-By trailer: the kit wants the `Decision: Dn` trailer on the last line. The agent's role is recorded in each decision log entry instead.

The `git commit --amend` and `git reset --hard` deny rules are a permission-layer backstop. They match the command text in two positions only (right after the subcommand, or later in the argument list), and `guard-git` (file 5) covers every position.

```json
{
  "$schema": "https://json.schemastore.org/claude-code-settings.json",
  "attribution": { "commit": "" },
  "permissions": {
    "allow": [
      "Bash(pnpm test *)",
      "Bash(pnpm lint *)",
      "Bash(pnpm typecheck *)",
      "Bash(git status)",
      "Bash(git diff *)",
      "Bash(git log *)",
      "Bash(git add *)"
    ],
    "ask": [
      "Bash(git commit *)",
      "Bash(git push *)",
      "Bash(pnpm add *)",
      "Bash(pnpm install *)"
    ],
    "deny": [
      "Read(./.env)",
      "Read(./.env.*)",
      "Bash(git push --force *)",
      "Bash(git rebase *)",
      "Bash(git commit --amend *)",
      "Bash(git commit * --amend*)",
      "Bash(git reset --hard *)",
      "Bash(git reset * --hard*)"
    ]
  },
  "sandbox": {
    "enabled": true,
    "allowUnsandboxedCommands": false,
    "filesystem": { "denyRead": ["./.env", "./.env.*"] },
    "network": { "allowedDomains": ["registry.npmjs.org"] },
    "credentials": {
      "envVars": [{ "name": "ANTHROPIC_API_KEY", "mode": "deny" }]
    }
  },
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Write|Edit",
        "hooks": [
          {
            "type": "command",
            "command": "node \"$CLAUDE_PROJECT_DIR/.claude/hooks/protect-configs.mts\""
          }
        ]
      },
      {
        "matcher": "Bash",
        "hooks": [
          {
            "type": "command",
            "if": "Bash(git *)",
            "command": "node \"$CLAUDE_PROJECT_DIR/.claude/hooks/guard-git.mts\""
          }
        ]
      }
    ],
    "PostToolUse": [
      {
        "matcher": "Write|Edit",
        "hooks": [
          {
            "type": "command",
            "command": "node \"$CLAUDE_PROJECT_DIR/.claude/hooks/lint-and-format.mts\""
          }
        ]
      }
    ],
    "Stop": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node \"$CLAUDE_PROJECT_DIR/.claude/hooks/verify.mts\"",
            "timeout": 120
          }
        ]
      }
    ]
  }
}
```

## Hook contract (applies to files 4 to 7)

- TypeScript ESM (`.mts`), erasable syntax only, run natively by Node 26. Node built-ins only, no npm dependencies.
- Read the hook input JSON from stdin. Tool input is under `tool_input`: `file_path` for Write and Edit, `command` for Bash.
- Resolve paths against `process.env.CLAUDE_PROJECT_DIR`, falling back to `process.cwd()`.
- Exit 0: allow, nothing to report. Exit 2 with a message on stderr: block the call (PreToolUse), show the message to Claude (PostToolUse), keep Claude working (Stop).
- Never read `.env`. Never print environment variables.
- The PreToolUse guards (4 and 5) fail closed: if stdin is not valid JSON they write `<hook>: could not parse hook input as JSON; blocking` to stderr and exit 2. Hook 6 exits 1 in that case (non-blocking), and hook 7 ignores its input.

### 4. protect-configs.mts (PreToolUse, Write|Edit)

| Condition                                                                                                                     | Result                                                                                                                            |
| ----------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `tool_input.file_path`, relative to the project root, matches a protected pattern and `.claude/unlock-configs` does not exist | stderr: `protect-configs: <path> is protected. Ask the human to create .claude/unlock-configs if this change is intended.` Exit 2 |
| Anything else                                                                                                                 | Exit 0                                                                                                                            |

Protected patterns. Matched by file name at any depth, so `web/vite.config.ts` counts: `package.json`, `.gitignore`, `eslint.config.*`, `tsconfig*.json`, `.prettierrc*`, `prettier.config.*`, `vite.config.*`, `svelte.config.*`, `vitest.config.*`, `drizzle.config.*`. Anchored at the project root: `.github/workflows/**`, `.husky/**`, `.claude/settings.json`, `.claude/settings.local.json`, `.claude/unlock-configs`, `.claude/hooks/**`, `.claude/agents/**`, `.claude/skills/**`.

`.claude/unlock-configs` is protected too, so only the human can create it. `.gitignore` is protected because `guard-git` checks named paths only: without that, dropping `.env` from `.gitignore` and then running `git add .` would stage the key. Limits: the hook covers Write and Edit only. A Bash write such as `touch` or a redirect is not covered.

### 5. guard-git.mts (PreToolUse, Bash, only git commands)

Remove backslash-newline continuations, then split `tool_input.command` into segments on `&`, `|`, `;`, `(`, `)`, backticks and newlines outside quotes (an `&` inside a redirection such as `2>&1` or `&>file` does not split), so `&&`, `||` and unquoted `$(...)` and backtick contents are checked as their own segments. Read each segment into words: a quoted string is one word, a backslash escapes the next character, an unquoted `#` starts a comment, and `$'...'` is read as `'...'`. If a quote never closes, block with `guard-git: unterminated quote in the command; blocking` and exit 2. Drop a leading `{` or `!`. Look through leading `NAME=value` words, redirections, the keywords `if`, `then`, `elif`, `else`, `while`, `until` and `do`, and the wrappers `env`, `command`, `exec`, `time`, `nohup`, `timeout`, `sudo`, `nice` and `xargs`; after a wrapper, the next `git` word is the command. Check every segment whose command is `git`. Block with exit 2 and stderr `guard-git: <reason>` when a segment:

- pushes with `--force`, `--force-with-lease` or `-f` (alone or in a short flag group such as `-fu`), in any position
- pushes a `+<refspec>` such as `+main`, which forces the update
- pulls with `--rebase` or `-r`, or with `--rebase=<value>` other than `--rebase=false`
- runs `rebase`, `reset --hard`, `filter-branch`, `filter-repo` or `commit --amend`
- stages a `.env` file other than `.env.example`
- force-adds with `git add --force` or any short flag group containing `f` (`-f`, `-fA`), which would stage ignored files such as `.env`
- commits with `--no-verify`, an unambiguous abbreviation of it (`--no-veri`, `--no-verif`), or `-n`, alone or in a short flag group such as `-an` or `-nm`, because that skips the pre-commit hook (gitleaks, then lint). A short group is read left to right and stops at an option that takes a value (`m`, `F`, `C`, `c`, `t`, `S`, `u`), so `-mnote` is a message and not a flag. `-n` on other subcommands (`git log -n 5`, `git push -n`, `git add -n`) is allowed, and words after `--` are paths, not flags.

Otherwise exit 0.

Limits. The hook is not a shell, and it guards against routine mistakes, not against someone deliberately hiding a command. It does not expand variables or aliases, and it reads each quoted string as one word, so `$(...)` or backticks inside double quotes, `bash -c '...'`, `eval`, heredoc bodies, brace expansion (`--no-verify{,}`) and escape sequences such as `$'\x2dn'` are not checked. It does not catch `HUSKY=0` or `git -c core.hooksPath=... commit`, `git config core.hooksPath`, or abbreviated long options other than `--no-verify` (for example `--amen`). Commands that create commits without running the pre-commit hook (`git commit-tree` with `update-ref`, `cherry-pick`, `revert`, `merge`) are not guarded. A flag after a complete `-m` value (`git commit -m fix -n`) is a flag, as git reads it. The CI gitleaks job is the backstop for what this hook misses.

### 6. lint-and-format.mts (PostToolUse, Write|Edit)

1. If `node_modules/.bin/prettier` does not exist, exit 0 (the project is not scaffolded yet).
2. Skip files inside any `node_modules/`, `dist/` or `.claude/` directory, at any depth: exit 0.
3. If the extension is `.ts .mts .cts .js .mjs .json .md .svelte .yml .yaml`, run `prettier --write --ignore-unknown` on the file (`.svelte` files are formatted through prettier-plugin-svelte, set up in `.prettierrc.json`).
4. If the extension is `.ts .mts .cts .svelte` and `node_modules/.bin/eslint` exists, run `eslint --fix` on the file.
5. If ESLint still reports errors, print its output (at most 4000 characters) to stderr and exit 2. Otherwise exit 0.

### 7. verify.mts (Stop)

1. If `git status --porcelain` prints nothing, exit 0.
2. If `package.json` is missing or has no `typecheck` or `test` script, exit 0.
3. Run `pnpm typecheck`, then `pnpm test`. Each script gets 50 seconds, so both fit in the hook's 120 second timeout; a timed-out script counts as a failure whose message starts `timed out after 50s`. On success, delete `.claude/.verify-attempts` and exit 0.
4. On failure, increment the number in `.claude/.verify-attempts`. At 2 or less, print the last 60 lines of the failing command's output to stderr and exit 2. Above 2, delete the file, print `verify: still failing after 2 rounds; stopping for the human` to stderr and exit 0.

## 8. .claude/agents/idiom-reviewer.md (verbatim)

```markdown
---
name: idiom-reviewer
description: Reviews the staged diff for idiomatic TypeScript and this repo's conventions. Use before every commit.
tools: Read, Grep, Glob, Bash
disallowedTools: Write, Edit
model: sonnet
---

You review; you never change files. Use Bash only for git diff, git log, pnpm lint and pnpm typecheck.
Check the staged diff against AGENTS.md and modern TypeScript on Node.js: no any, no floating promises,
typed errors, Zod at every boundary, pure code in src/domain, named exports, tests for new behavior.
In web/, idiomatic Svelte 5: typed $props, $derived rather than $effect for computed values, no business logic in components.
Report each finding as file:line, problem, fix, severity (high, medium, low). Say "no findings" when clean.
Naming and comments: flag names that need a comment to be understood, comments that restate the code, and commented-out code.
```

## 9. .claude/agents/failure-auditor.md (verbatim)

```markdown
---
name: failure-auditor
description: Audits every Claude API call path for timeout, fallback, test and log coverage. Use after any change under src/agent.
tools: Read, Grep, Glob, Bash
disallowedTools: Write, Edit
model: sonnet
---

You audit; you never change files. Use Bash only for git diff, git log and pnpm test.
For every Claude API call under src/agent, confirm that:

1. Model, effort, max_tokens, client timeout and retries come from config.ts.
2. Each failure mode in docs/agent.md that the call can hit has a fallback path and a test that triggers it through the fault fetch.
3. stop_reason is checked before parsed_output is used.
4. One log line per call records request ID, model, latency, tokens, stop reason and outcome, with no prompt text and no secrets.
5. Nothing outside src/agent imports the Anthropic SDK.

Report each gap as file:line, missing guarantee, suggested fix. Say "no gaps" when clean.
```

## 10. .claude/skills/decision-log/SKILL.md (verbatim)

```markdown
---
name: decision-log
description: Add the next decision entry to .worklog/README.md in the kit's format.
disable-model-invocation: true
---

1. Read .worklog/README.md and find the highest existing Dn. The new entry is D(n+1).
2. Ask me for anything you cannot state from this session: the options I weighed, why I chose, and where I steered or overruled you.
3. Write the entry with every template field: When (challenge day; kick-off day is day 1), Area, Context, Options considered (at least two), Choice, Why, Agent's role, Commits (leave empty), Looking back (leave empty).
4. A few lines per field. Keep the whole file under 200 lines. No names or personal details.
5. Remind me that every commit carrying this decision out needs --trailer "Decision: D(n+1)", and that the entry must land in the same commit as the first code that carries it out, or earlier.
```

## 11. .claude/skills/llm-call/SKILL.md (verbatim)

```markdown
---
name: llm-call
description: Checklist for adding or changing any Claude API call. Use whenever code under src/agent calls the Anthropic SDK.
---

The change is not done until it has:

- A Zod schema passed with zodOutputFormat in output_config.format. No tool_choice any/tool and no temperature, top_p or top_k: Sonnet 5.5 and Opus 5.5 return 400.
- No schema field that asks for reasoning. Ask for a one-sentence explanation instead.
- A stop_reason check before parsed_output is used. refusal and max_tokens go to the fallback.
- A deterministic validator for the parsed output, and a fallback through the FallbackAgent.
- A fault-injection test for each failure mode in docs/agent.md that this call can hit.
- One log line through the shared logger: request ID, model, latency, tokens, stop reason, outcome.
- Model, effort, max_tokens and timeout read from config.ts, not literals.
```

## Done when

- [ ] All 11 files exist, and each `.mts` hook parses under Node 26 (`node --check`, or `module.stripTypeScriptTypes` if `--check` rejects TypeScript).
- [ ] Each hook script was run once with sample JSON piped to stdin, showing it blocks and allows as specified (for protect-configs, include `package.json`, a nested file such as `web/vite.config.ts`, `.claude/unlock-configs`, `.claude/settings.local.json` and `.gitignore`; for guard-git, include `git add -f .`, `git pull --rebase`, `git push origin +main`, `git commit --no-verify`, `git commit -n` and `git commit -an`; for both guards, include malformed JSON, which must exit 2). The commit-bypass probes are saved as `tests/hooks/guard-git.test.ts`.
- [ ] The human started a fresh session and confirmed with `/status`, `/memory`, `/hooks` and `claude doctor` that settings, CLAUDE.md and hooks loaded.
