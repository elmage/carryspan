Personal learning paths built from Proxify's skill graph.

**Demo video:** TODO: add the video link here before submitting <!-- VIDEO-LINK-PLACEHOLDER -->

## Stack

- TypeScript on Node.js 26
- pnpm 9
- Fastify 5 (API), Zod 4 (schemas and validation)
- SQLite with Drizzle ORM and better-sqlite3
- Vitest
- Svelte 5 with Vite (thin UI, built to `web/dist` and served by the API)
- Claude through `@anthropic-ai/sdk`, optional: the app works without it

## Run it locally

Prerequisites:

- Node.js 26 (version in `.nvmrc`)
- pnpm 9.12 (version in `package.json`)
- Optional, only to commit: [gitleaks](https://github.com/gitleaks/gitleaks) for the pre-commit hook (`brew install gitleaks`)

```sh
pnpm install
pnpm dev
```

No API key and no `.env` file are needed. The SQLite file `carryspan.db` is created and migrated at start.

`pnpm dev` starts the API and the UI together. The API listens on `http://127.0.0.1:3000`. Interactive API docs (Swagger UI) are at `/docs`, the OpenAPI document at `/docs/json`, and a liveness check at `GET /health`. To check the install, run `pnpm test`: it needs no network and no key.

Open the UI at `http://localhost:5173` in development (Svelte 5, Vite). Vite proxies `/health` to the API on `127.0.0.1` and follows `PORT` if you change it, but not `HOST`. To serve the built UI from the API itself, run `pnpm build`, then `pnpm dev:api`, and open `http://127.0.0.1:3000`. The API reads the list of built files once at start-up, so restart it after every `pnpm build`. Without a `web/dist` build the API starts anyway and logs one warning.

Settings come from environment variables, or from a `.env` file in the repo root (drizzle-kit reads the same file):

| Variable            | Default        | Meaning                                                                                                                 |
| ------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `PORT`              | `3000`         | HTTP port                                                                                                               |
| `HOST`              | `127.0.0.1`    | Interface to bind                                                                                                       |
| `DB_PATH`           | `carryspan.db` | SQLite file (`:memory:` for a throwaway database)                                                                       |
| `LOG_LEVEL`         | `info`         | `fatal`, `error`, `warn`, `info`, `debug`, `trace`, `silent`                                                            |
| `ANTHROPIC_API_KEY` | empty          | Switches the Claude goal mapping on. Empty, the keyword matcher maps every goal                                         |
| `ALLOW_FAULTS`      | `0`            | `1` lets the `x-fault` header simulate an agent failure; anything else ignores it. Demos only (docs/agent.md section 8) |

## Agent feature

Claude (`claude-haiku-5-5`) maps a free-text goal to a goal template and suggested skill targets, with a one-sentence rationale. You accept or edit the targets before the gap analysis and learning path use them. The deterministic keyword matcher produces the same kind of answer, so nothing depends on the LLM.

When the agent fails, the user still gets an answer: the keyword matcher replies, the route returns 200 with `source: "fallback"` and a `fallbackReason`, and one log line records the failure.

| Situation                                                       | Result                                                                      |
| --------------------------------------------------------------- | --------------------------------------------------------------------------- |
| No `ANTHROPIC_API_KEY`                                          | Agent off, matcher answers (`no_key`)                                       |
| No complete answer within 8 s                                   | Matcher answers (`timeout`)                                                 |
| Rate limit, overload, 5xx, bad key, dropped connection          | Matcher answers (`unavailable`)                                             |
| Refusal, cut-off or invalid reply, unknown template or skill id | Reply dropped whole, matcher answers (`refusal`, `malformed`, `unknown_id`) |
| 3 failures in a row                                             | Circuit breaker pauses the agent for 60 s (`circuit_open`)                  |
| `?agent=off` on the goal-mapping route                          | Matcher only (`not_requested`)                                              |

To see a failure in a demo, start with `ALLOW_FAULTS=1` and send an `x-fault` header (`timeout`, `slow`, `malformed`, `refusal`, `unknown_skill`) to the goal-mapping route. Details: [docs/agent.md](docs/agent.md).

## Commands

- `pnpm dev`: API and UI with reload (`pnpm dev:api` and `pnpm dev:web` run them separately)
- `pnpm build`: build the UI into `web/dist`
- `pnpm test`: unit and HTTP tests, no network, no API key
- `pnpm typecheck`: `tsc --noEmit`, then `svelte-check --fail-on-warnings` for `web/`
- `pnpm lint`: ESLint (type-checked rules) and `prettier --check`
- `pnpm eval`: goal-mapping evals against the real Claude API (needs `ANTHROPIC_API_KEY`)

## Submission

- Decision log: [.worklog/README.md](.worklog/README.md)
- Session logs: [agent-logs/](agent-logs/)
- Agent configuration: [AGENTS.md](AGENTS.md), [CLAUDE.md](CLAUDE.md), `.claude/`, [docs/agent.md](docs/agent.md)
