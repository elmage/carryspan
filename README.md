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

The API listens on `http://127.0.0.1:3000`. Interactive API docs (Swagger UI) are at `/docs`, the OpenAPI document at `/docs/json`, and a liveness check at `GET /health`. No API key is needed.

Settings come from environment variables, or from a `.env` file in the repo root (drizzle-kit reads the same file):

| Variable    | Default        | Meaning                                                      |
| ----------- | -------------- | ------------------------------------------------------------ |
| `PORT`      | `3000`         | HTTP port                                                    |
| `HOST`      | `127.0.0.1`    | Interface to bind                                            |
| `DB_PATH`   | `carryspan.db` | SQLite file (`:memory:` for a throwaway database)            |
| `LOG_LEVEL` | `info`         | `fatal`, `error`, `warn`, `info`, `debug`, `trace`, `silent` |

## Commands

- `pnpm dev`: API with reload
- `pnpm test`: unit and HTTP tests, no network, no API key
- `pnpm typecheck`: `tsc --noEmit`
- `pnpm lint`: ESLint (type-checked rules) and `prettier --check`
