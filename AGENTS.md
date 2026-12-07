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
- Tests live in tests/ mirroring src/, and tests/web/lib for web/src/lib. All new code is written test-first: see Test-driven development.
- An LLM feature ships with: Zod schema, validator, fallback, fault-injection test, one log line.
- web/ runs Svelte 5 in forced runes mode (compilerOptions.runes: true in svelte.config.ts). Svelte 4 syntax (export let, $:, on:click) fails pnpm typecheck.
- Names say what a thing is or does; no abbreviations. Small functions with one job.
- Comments explain why, never what: non-obvious decisions, constraints, workarounds. No comments that restate the code, no commented-out code.

## Test-driven development

Every feature and every bug fix starts with a failing test. This covers everything under src/ and the logic in web/src/lib.

1. Red: write the test first, then run it alone (`pnpm test tests/domain/<name>.test.ts`) and read the failure. It must fail on the behavior under test: a wrong or missing result. A failure from a typo, a bad import or a type error does not count, and a test that passes before the code exists proves nothing. For new code, first add a stub with the final signature that returns a wrong value, so the test fails on an assertion and not on a missing import. Show the failing output in the session before writing the code.
2. Green: write the least code that passes. No behavior the tests do not ask for.
3. Refactor with the tests green. Before committing, run pnpm test, pnpm typecheck and pnpm lint.

- A bug fix starts with a regression test that reproduces the bug and fails. Then the fix.
- Fix the code, not the test. If the test is wrong, say why before changing it.
- A test and the code that satisfies it land in the same commit, so pnpm test is green at every commit.
- Tests run offline: no network, no API key.

### Agent code

Build each LLM feature in this order, every step red then green:

1. The deterministic fallback, so the feature works with no key.
2. The Zod schema and the validator, driven by valid and invalid model output.
3. The call itself, against a canned model response.
4. One fault-injection test per failure mode in docs/agent.md that the call can hit, triggered through the fault fetch. Step 3 covers only the happy path, so each fault test fails until the call handles that failure. Each asserts the fallback result and the one log line.

The first LLM feature creates the fault fetch, test-first. docs/agent.md must exist before any work in src/agent starts: if it does not, write it first.

Each new prompt also ships eval cases and offline canned-output tests of its expected output shapes, for goal mapping and plan personalization. pnpm eval is not part of this loop: it runs the eval cases against the real API, and the human runs it. The code around a prompt (parsing, validation, fallback) is still test-first.

### UI code

Vitest runs in node, so Svelte components are not unit-tested. Put UI logic (parsing, formatting, state transitions) in web/src/lib and write it test-first in tests/web/lib; business rules stay in the API. Markup and styling are checked by pnpm typecheck and by looking at the page in a browser.

## Decision log

- Every real decision gets an entry in .worklog/README.md (the human runs /decision-log), in the same commit as the first code that carries it out, or earlier.
- Every commit that carries a decision out ends with one trailer per decision, for example: Decision: D7

## Do not

- Read .env or print environment variables. No secrets in code, logs, fixtures, the DB or commit messages.
- Edit package.json, .gitignore, lint, TypeScript, Prettier, Vite, Svelte, Vitest, Drizzle, CI or .claude config without asking. A hook enforces this.
- Add or install dependencies yourself. Name the packages and the human installs them.
- Rewrite git history: no rebase, no amend, no force-push.
- Use tool_choice any/tool, or temperature/top_p/top_k, with Claude Sonnet 5.5 or Opus 5.5: both return 400.
