Personal learning paths built from Proxify's skill graph.

**Stack:** TypeScript (Node.js)

## Run it locally

Prerequisites:

- Node.js 26 (version in `.nvmrc`)
- pnpm 9.12 (version in `package.json`)
- [gitleaks](https://github.com/gitleaks/gitleaks) for the pre-commit hook (`brew install gitleaks`)

```sh
pnpm install
pnpm dev
```

`pnpm dev` starts the API and the UI together. The API listens on `http://127.0.0.1:3000`. Interactive API docs (Swagger UI) are at `/docs`, the OpenAPI document at `/docs/json`, and a liveness check at `GET /health`. No API key is needed.

The UI (Svelte 5, Vite) is at `http://localhost:5173` in development. Vite proxies `/health` to the API on `127.0.0.1` and follows `PORT` if you change it, but not `HOST`. To serve the built UI from the API itself, run `pnpm build`, then `pnpm dev:api`, and open `http://127.0.0.1:3000`. The API reads the list of built files once at start-up, so restart it after every `pnpm build`. Without a `web/dist` build the API starts anyway and logs one warning.

Settings come from environment variables, or from a `.env` file in the repo root (drizzle-kit reads the same file):

| Variable            | Default        | Meaning                                                                                                                 |
| ------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `PORT`              | `3000`         | HTTP port                                                                                                               |
| `HOST`              | `127.0.0.1`    | Interface to bind                                                                                                       |
| `DB_PATH`           | `carryspan.db` | SQLite file (`:memory:` for a throwaway database)                                                                       |
| `LOG_LEVEL`         | `info`         | `fatal`, `error`, `warn`, `info`, `debug`, `trace`, `silent`                                                            |
| `ANTHROPIC_API_KEY` | empty          | Switches the Claude goal mapping on. Empty, the keyword matcher maps every goal                                         |
| `ALLOW_FAULTS`      | `0`            | `1` lets the `x-fault` header simulate an agent failure; anything else ignores it. Demos only (docs/agent.md section 8) |

## Commands

- `pnpm dev`: API and UI with reload (`pnpm dev:api` and `pnpm dev:web` run them separately)
- `pnpm build`: build the UI into `web/dist`
- `pnpm test`: unit and HTTP tests, no network, no API key
- `pnpm typecheck`: `tsc --noEmit`, then `svelte-check --fail-on-warnings` for `web/`
- `pnpm lint`: ESLint (type-checked rules) and `prettier --check`
