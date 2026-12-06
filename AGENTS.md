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
