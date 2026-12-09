## About your build

|                                 |                                                                           |
| ------------------------------- | ------------------------------------------------------------------------- |
| Stack you built in              | TypeScript on Node.js 26, pnpm, Fastify 5, Zod 4, SQLite (Drizzle, better-sqlite3), Vitest, Svelte 5 with Vite |
| Interface (API, CLI, UI, other) | HTTP API with OpenAPI docs, thin Svelte UI                                |
| Coding agent(s) and model(s)    | Claude Code (Opus 5.5, Sonnet 5.5)                                        |
| LLM used in the agent feature   | Claude Haiku 5.5 (goal mapping); plan personalization was planned, not built |
| Extensions built, if any        | Built: fault injection (D19), agent status route and toggle (D21). Skipped: daily budget, Markdown export |

## Decisions
### D1. Build in TypeScript on Node.js, not Python
- **When:** day 1 · **Area:** tooling
- **Context:** The Close tier allows TypeScript (Node.js) or Python, scored the same way.
- **Options considered:** TypeScript on Node.js with Fastify; Python with FastAPI.
- **Choice:** TypeScript on Node.js 26 with Fastify and Zod.
- **Why:** Idiom is scored, and I review Node code faster and more critically than Python, so I can check the agent's output in three days. Trade-off: less new-stack learning.
- **Agent's role:** Claude read the starter kit and compared both stacks against the scoring rules. I made the call.
- **Commits:** 53c5c3b
### D2. Deterministic core, with the LLM as an optional layer
- **When:** day 1 · **Area:** architecture
- **Context:** The agent feature is judged partly on what happens when an LLM call fails, and the skill graph has no prerequisites, levels or effort.
- **Options considered:** The LLM generates the whole path; a deterministic planner with an LLM layer that personalizes it.
- **Choice:** Gap, ordering and progress are pure functions. Claude maps goals and personalizes plans behind one interface, with a deterministic fallback.
- **Why:** All five capabilities work without the API, failures degrade to a labeled baseline instead of an error, and the domain is testable offline. Trade-off: two implementations of the planner interface.
- **Agent's role:** Claude (in chat, during planning) researched the brief and proposed this; I accepted it because the app keeps working when the API fails or there is no key. Claude Code implements it from day 1.
- **Commits:** 49d4b97, 703f178, 83059a9, de86fb6, 5d600df, ffb03fb, 9c7257c, fdc12b1, 403ad87, d6e5843, 5f2e943, ce1fbcd, 48c33bf
### D3. HTTP API first, thin UI last
- **When:** day 1 · **Area:** interface
- **Context:** Any interface is allowed, and the video must show all five capabilities clearly.
- **Options considered:** CLI only; HTTP API plus a thin UI; a full single-page app. For the UI: Svelte or Vue.
- **Choice:** Fastify API with OpenAPI docs first, then a thin Svelte UI.
- **Why:** The API is testable with app.inject and demoable through Swagger if time runs out; a UI makes the video easier to follow. Svelte over Vue because I am doing a deep dive into Svelte 5 and can learn from the generated code. Trade-off: UI polish comes last.
- **Agent's role:** Claude (chat) proposed API-first with a thin Vue UI. I overruled the framework and chose Svelte for learning. Claude Code builds the UI on day 3.
- **Commits:** 53c5c3b, 90349ff, 4231293
### D4. Keep secrets out of the agent's reach in layers
- **When:** day 1 · **Area:** agent setup
- **Context:** No secret may reach the repo, the logs or stored data, and Claude Code transcripts keep whatever the agent reads in plain text.
- **Options considered:** .gitignore plus instructions in AGENTS.md; enforcement through permissions, the sandbox and env-var hiding.
- **Choice:** Deny rules for .env, sandbox read denial, ANTHROPIC_API_KEY hidden from sandboxed commands, the key only in .env loaded by the app, and a gitleaks pre-commit hook, added with the scaffold.
- **Why:** Each layer closes a path the others leave open, per Proxify's canary tests. Trade-off: Claude cannot run the app against the real API, so I run live checks myself.
- **Agent's role:** Claude wrote the settings and hooks from my spec; I reviewed each file and ran the canary test. A Claude Code review found gaps in the hooks (unprotected files, fail-open guards); I had them fixed and re-checked.
- **Commits:** d6c6541, 3830030, 8040c6f, ef8d95c
### D5. SQLite via Drizzle for storage
- **When:** day 1 · **Area:** data
- **Context:** Skill profiles, goals and progress need storing, and the app must run with no API key and no services to host.
- **Options considered:** Drizzle on better-sqlite3; Drizzle on Node 26's built-in node:sqlite; a PostgreSQL server.
- **Choice:** SQLite through Drizzle, with better-sqlite3 as the driver.
- **Why:** It works offline with no setup, and reviewers can run it after a plain pnpm install. Typed schema and queries suit a stack where idiom is scored. better-sqlite3 is synchronous and :memory: databases need no cleanup, so database tests take milliseconds; I took it over node:sqlite by default, mainly for Drizzle support and years of production use; node:sqlite is newer and I am not sure how stable it is with the Drizzle version in use. Trade-off: one writer at a time, and a native module to build.
- **Agent's role:** I specified SQLite with Drizzle in AGENTS.md. Claude Code wired it up with better-sqlite3, checked it loads on Node 26 (it does, 13.2.0) and named node:sqlite as the fallback. Nothing was overruled.
- **Commits:** 4451d8e, de86fb6
### D6. One root package, unprefixed routes and an explicit dev proxy
- **When:** day 2 · **Area:** tooling
- **Context:** The Svelte UI needs its own build and a dev server that reaches the API, whose routes (`/health`, `/docs`) have no prefix.
- **Options considered:** One root package.json or a pnpm workspace with web/ as a package; unprefixed routes with an explicit Vite proxy list or the API under `/api`; `concurrently` or `pnpm run --parallel` to start both.
- **Choice:** One root package, no package.json in web/. Routes stay unprefixed, and the proxied paths live in one constant in `web/vite.config.ts`. `pnpm dev` runs `dev:api` and `dev:web` through `concurrently`.
- **Why:** A UI that only talks to the API over HTTP needs no package of its own, and one install, lockfile and CI pipeline save time. `pnpm run --parallel` was judged unreliable in a single-package repo. Trade-off: every route the browser calls must be added to the proxy list by hand.
- **Agent's role:** Claude proposed all three choices, including `concurrently`; I accepted them unchanged.
- **Commits:** 1f22e56
### D7. Fastify serves the built UI itself, with no separate client app
- **When:** day 2 · **Area:** architecture
- **Context:** The thin Svelte UI needs a way to reach the browser, and the API already owns `/health` and `/docs`.
- **Options considered:** A monorepo with an API app and a SvelteKit client; `@fastify/static` with `wildcard: false` (one route per built file); the same plugin with a catch-all and an index.html fallback.
- **Choice:** `@fastify/static` with `wildcard: false`, registered last so file routes never shadow `/docs` or the API. A missing `web/dist` logs one warning and the API runs without the UI. No SPA fallback.
- **Why:** A SvelteKit monorepo broadens scope in a time-bound task. Per-file routes leave no catch-all to collide with `/docs`, and one page with no client routing needs no fallback (Claude's reasoning, which I accepted). Trade-off: the file list is read at start-up, so the API must restart after every `pnpm build`.
- **Agent's role:** Claude proposed `wildcard: false`, the last registration, the warning-only behavior and no fallback; I accepted them. The SvelteKit monorepo was my own alternative, and I rejected it.
- **Commits:** 1f22e56
### D8. Security headers on the UI files only, through setHeaders
- **When:** day 2 · **Area:** security
- **Context:** Once Fastify serves the built UI, the page needs browser-side protections, and the API sent no security headers.
- **Options considered:** `setHeaders` in `@fastify/static`, so only UI files get headers; `@fastify/helmet` on every response (a new dependency); no headers.
- **Choice:** UI files get a CSP (`default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'`), `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin`. API JSON and `/docs` get none.
- **Why:** No new dependency, and a strict CSP fits because the built `index.html` has no inline script or style. `/docs` already sends its own CSP. Tests check the headers are on UI files and absent from `/health` and `/docs`. Trade-off: API responses have no such headers until helmet is added. I have not checked the page in a browser under this CSP yet.
- **Agent's role:** Claude raised the missing headers in a code review and proposed `setHeaders`; I accepted it.
- **Commits:** 1f22e56
### D9. The UI parses /health with the API's own Zod schema
- **When:** day 2 · **Area:** architecture
- **Context:** The UI must check the `/health` response before trusting it. My first version used a hand-written type guard in `web/`, a second copy of the API's contract.
- **Options considered:** A hand-written guard in `web/`; sharing the Zod schema from `src/http/schemas/`; a typed client generated from the OpenAPI document.
- **Choice:** The schema lives in `src/http/schemas/health.ts`, which imports only Zod. The route uses it and `web/src/lib/health.ts` parses with it.
- **Why:** One schema means a response change fails typecheck or tests in both places, and the guard a review flagged is gone. A generated client was too much machinery for one endpoint. Trade-offs: Zod ships in the UI bundle (97 kB, 32 kB gzipped), and `web/` imports from `src/http/schemas/`, an exception to "the UI talks to the service only through the HTTP API". The schema file stays free of server code.
- **Agent's role:** The idiom review flagged the guard as a duplicate contract. I asked for the findings to be fixed, and Claude's plan moved the schema; I approved it unchanged.
- **Commits:** 1f22e56
### D10. Domain rules: a 0 to 4 level scale, a hand-written prerequisite overlay and fixed effort constants
- **When:** day 2 · **Area:** domain
- **Context:** The skill graph has no levels, prerequisites or effort, and the path must work with no API key. The rules had to be fixed in docs/domain.md before any domain code is written test-first.
- **Options considered:** Levels: five string names, or integers 0 to 4. Prerequisites: every category parent as hard, or hard edges only from a hand-written overlay with parents as a soft hint. Effort: flat hours per skill, hours per level step with a transfer discount, or an LLM estimate.
- **Choice:** Integer scale 0 to 4, 0 never stored. Hard prerequisites only from `data/skill-overlay.json` (16 entries, 17 edges); parents give a soft sort preference, a transfer discount and a warning. Effort is 8, 16, 32 and 64 hours per level step, minus 25% when the parent is known or 15% when a sibling is known (level 2+), rounded once per skill.
- **Why:** Integers compare and subtract; the names are labels. The data shows parents are not prerequisites (Next.js sits under Node.js but needs React.js), so only written edges may block. Constants keep paths reproducible and testable offline, and the LLM can refine them later. Trade-offs: hours and discounts are estimates, not measurements; with 17 edges most of the 100 skills have no overlay prerequisite.
- **Agent's role:** I asked Claude Code to list candidate cross-branch edges from the real skill IDs and wait for my pick. It proposed 20 candidates with 23 edges; I kept 17 and dropped 6 (OpenAI API, FastAPI and Microservices -> REST API; Microservices -> Docker; Data Engineering -> Python; Docker -> Linux) by the rule that an edge must be a hard prerequisite. Claude then updated the spec. My plan fixed the structure; Claude chose the numbers (hours, discounts, the 250-hour warning), took the overlay file name from AGENTS.md instead of the plan input and wrote the gap rules. A subagent reviewed the spec twice and Claude fixed the ambiguities it found; I approved the plan unchanged.
- **Commits:** 5d600df, 4759105, d7b3183, 360cda2, b21a354
### D11. Skill graph: a pure builder in the domain, file reading outside it, and its own error for skills.json
- **When:** day 2 · **Area:** architecture
- **Context:** The skill graph must load and validate data/skills.json at start-up and merge the overlay. Lint bans `node:fs` in `src/domain`, and docs/domain.md said every start-up failure throws `InvalidOverlayError`, which would mislabel a duplicate skill ID.
- **Options considered:** Read files inside `src/domain` by static JSON import; relax the lint rule for one file; a pure `buildSkillGraph` in `src/domain` with a thin reader outside. For skills.json failures: reuse `InvalidOverlayError` or add `InvalidSkillGraphError`.
- **Choice:** `buildSkillGraph(skillsJson, overlayJson)` in `src/domain` does all validation and lookups; `src/load-skill-graph.ts` reads and parses the files at start-up, so a broken file stops the service. skills.json problems throw `InvalidSkillGraphError`, overlay problems `InvalidOverlayError`; both list every problem in one pass.
- **Why:** The domain stays free of I/O, so rules are tested with inline data and the lint boundary stays. JSON imports would fix file paths in the domain and leave read errors untestable, and I do not change lint config without asking. A separate error says which file to fix. Trade-off: two modules instead of one, and the spec text changed.
- **Agent's role:** I said to build it in `src/domain`. Claude found the lint ban while planning, proposed the split and the new error, and flagged the deviation. I approved the plan unchanged.
- **Commits:** b21a354, 360cda2, d7b3183, 4759105
### D12. Test-first for all new code, with a strict red step
- **When:** day 2 · **Area:** testing
- **Context:** AGENTS.md required test-first for domain logic only, and Claude Code wrote code before its tests.
- **Options considered:** Test-first for the domain only; leave it to the agent per task; test-first for all new code with a strict red step; the same plus a DOM test setup (jsdom or Playwright) for Svelte components.
- **Choice:** Every feature and bug fix under src/ and web/src/lib starts with a failing test, run alone, with its output shown before the code. It must fail on the behavior, not on a typo, bad import or type error, so new code gets a stub with a wrong return value first. Green is the least code; the code is fixed, not the test; test and code share a commit; tests run offline. LLM features go in a fixed order: fallback, Zod schema and validator, the call against a canned response, one fault-injection test per failure mode. The first one creates the fault fetch, docs/agent.md comes before any src/agent work, and each prompt ships eval cases (the human runs `pnpm eval`). Svelte components are not unit-tested; their logic lives in web/src/lib.
- **Why:** A test that passes before the code exists proves nothing, so red output is the evidence. One commit per test and code keeps pnpm test green throughout. A written rule applies the same in every session. I rejected a DOM setup: a dependency and config for little gain on a thin UI. Trade-off: markup and styling are checked by typecheck and by eye.
- **Agent's role:** I wrote the rule alone after Claude Code wrote code before its tests. Nothing was overruled; Claude Code follows it from now on.
- **Commits:** 2649ad3
### D13. Goal mapping and path as two routes, with the no-LLM matching rules specified in docs/domain.md
- **When:** day 3 · **Area:** architecture
- **Context:** The learning path needed goal templates as the no-LLM goal mapping. Gap analysis takes targets in the body, and docs/domain.md section 6 pointed to a docs/agent.md that does not exist yet and must exist before any src/agent work.
- **Options considered:** Routes: two (a path route with targets in the body, and a goal-mapping route for the stored goal text) or one route that maps the stored goal when no targets are sent and needs a rule for "no template matches". Spec: rules in docs/domain.md with code in src/domain, or docs/agent.md first with the fallback in src/agent.
- **Choice:** Two routes. `POST /skill-profiles/:id/learning-path` takes `{ targets, excludedSkillIds }`. `GET /skill-profiles/:id/goal-mapping` answers `{ templateId, targets }`, or `{ templateId: null, targets: [] }` when nothing matches. The matching rules (normalize, whole-word keywords, score, tie-breaks) are in docs/domain.md section 6; the code is pure functions in src/domain.
- **Why:** The LLM mapper and the LLM personalizer later each replace the fallback of one route, not both behind one request. Matching is deterministic, so it needs no agent design before an LLM call exists, and with nothing under src/agent the failure-auditor has nothing to audit. Trade-off: the path route does not read the stored goal, so a client passes the mapping's targets; docs/agent.md and the fault fetch wait for the LLM work.
- **Agent's role:** Claude put both questions to me and recommended the two routes and the domain.md spec; I took both and approved the plan. Claude chose the keyword table, the tie-break order and fast-check for the property test, which I installed.
- **Commits:** ffb03fb
### D14. Progress as a state derived from the profile, with path versions stored as JSON snapshots
- **When:** day 3 · **Area:** domain
- **Context:** The progress check must tell when a step is done, what comes next and what a goal change alters. docs/domain.md section 9 had the version and diff types but not where a version lives or what triggers a replan; example 2 needs two marks and one diff.
- **Options considered:** Marking done flips a derived state and replans only when the goal is posted again, or replans and stores a version on every mark. Diff before-values: the old version as it stands at replan time, or as first planned. Storage: one JSON snapshot per version, or normalized tables.
- **Choice:** A step is done when the profile level of its skill is at least its target level; no progress is stored. Marking done sets the level to the larger of current and target and keeps the years. Posting the goal replans and stores a new version, or answers 200 with an empty diff and stores nothing when the plan is identical. Before-values describe the old version at replan time (example 2: 270 to 266 h, next step 75 to 75). A version is stored once as JSON (steps and warnings), keyed by profile and version number, and parsed with the domain schema on read.
- **Why:** Versions grow only when I post a goal, so a replan is one visible event and example 2 reads as written. Marking stays cheap, and stored hours stay as planned until the next replan. Before-values show what the replan itself changes and match what the progress route showed just before it. A version is written once and read whole, so JSON avoids four or five tables; the CHECKs and the parse on read guard its shape. Trade-offs: a discount a finished skill gives its siblings shows only at the next replan; stored steps cannot be queried one by one.
- **Agent's role:** Claude put the two questions to me with a recommendation each; I took both and approved the plan. Claude proposed the JSON storage and four routes (201 when a version is stored, 200 when nothing changed) in that plan.
- **Commits:** 9c7257c
### D15. A failing database close after a failed start-up: throw both errors in one AggregateError
- **When:** day 4 · **Area:** error handling
- **Context:** `createService` opens the database before it migrates and builds the app. The catch that closes it after a failed start-up (040f406) let a failing close replace the migration or build error, hiding the real cause.
- **Options considered:** Leave it; log the close error and rethrow the original; throw an `AggregateError` of both.
- **Choice:** `AggregateError([startUpError, closeError], 'Start-up failed and the database did not close')`, start-up error first. If the close succeeds, the original error is rethrown unchanged.
- **Why:** Neither error is lost and the start-up error keeps its stack. No logger exists at that point, so logging had no clean place. `describeStartupError` needed no change because `util.inspect` prints every inner error. Trade-off: the thrown error is no longer the original, so a caller checking its type must look in `errors`.
- **Agent's role:** Claude raised the gap and two options and left the call to me. I chose the `AggregateError` and had it built test-first. idiom-reviewer pointed out the choice belonged in this log.
- **Commits:** 7066311 · **Looking back:** `createService` in `src/create-service.ts` still throws the `AggregateError` when the close fails too.
### D16. Goal mapping runs on Claude Haiku 5.5 at low effort, with a 2048 token cap
- **When:** day 4 · **Area:** LLM integration
- **Context:** Goal mapping reads a free-text goal and picks one of five templates, with targets from the 100-skill catalog. It runs inside `GET /skill-profiles/:id/goal-mapping`, so a person waits, and each request costs a call (nothing is cached). The keyword matcher answers whenever the call fails.
- **Options considered:** Haiku 5.5 or Sonnet 5.5; effort `low` or the default; a cap of 2048 output tokens or a larger one.
- **Choice:** `claude-haiku-5-5`, effort `low`, `max_tokens` 2048, all constants in `src/config.ts`. No temperature, top_p, top_k or forced `tool_choice`.
- **Why:** Latency, because the call sits inside a GET; cost, because every request costs a call; and a small task: picking a template from a known catalog is a short classification, and the validator rejects any unknown template or skill id; the eval cases will measure the picks. The cap is 2048 because Haiku 5.5 thinks by default and thinking counts against it, so a tight cap could cut the reply off. Trade-off: a smaller model may pick wrongly on a vague goal, and the person edits the suggestion. I have not run `pnpm eval` with a key yet, so the choice is not measured.
- **Agent's role:** I named Haiku. Claude Code proposed effort `low` and the 2048 cap in its plan; I approved the plan and took the settings as built.
- **Commits:** 36750a9 · **Looking back:** The model, effort and token cap are still the constants in `src/config.ts`; `pnpm eval` has not been run with a key in this log.
### D17. One abort budget for the whole Claude call: the timeout per attempt multiplied by the number of attempts
- **When:** day 4 · **Area:** error handling
- **Context:** The SDK's timeout (10 s per attempt, one retry) stops when the response headers arrive, and the SDK obeys a `Retry-After` of any length. The failure-auditor showed a long `Retry-After`, or a body that stalls after the headers, could hold the GET for minutes.
- **Options considered:** Keep the SDK's timeout and retries; turn retries off; one abort signal for the whole call derived from the settings; a separate budget setting.
- **Choice:** `AbortSignal.timeout(timeout × (retries + 1))` on every call, 20 s by default. It also ends the sleep before a retry and the body read. A call that runs out is a `timeout` failure and the keyword matcher answers.
- **Why:** It bounds the GET at 20 s, keeps the retry for a 5xx or dropped connection, and adds no setting that could disagree with the other two. Trade-offs I accept: a 429 whose `Retry-After` exceeds the budget is logged `timeout` with no request id, not `rate-limited`, and still holds the GET for the full 20 s.
- **Agent's role:** The failure-auditor, a Claude Code subagent, found the unbounded wait. Claude Code proposed the budget and built it test-first with a fault test per way to spend it; I took it as built.
- **Commits:** 36750a9 · **Looking back:** Replaced by D18; the 20 s budget is gone and `src/config.ts` sets 8 s per attempt.
### D18. The agent layer fails safely: its own retry policy, and a breaker that a reply from the model never trips
- **When:** day 4 · **Area:** error handling
- **Context:** D17 bounded the call at 20 s and left retries to the SDK. A dead API still cost every request the full wait, and a response could not say why the keyword matcher answered. My task asked for 8 s per call, one retry only on a network error or 5xx, a pause after 3 failures in a row, and a `fallbackReason` on every fallback.
- **Options considered:** One 8 s budget for the whole call or 8 s per attempt; retry a timeout or not; a breaker counting every failure or only those that are not a model reply; my six reasons or one more for failures that are neither a timeout nor a bad reply.
- **Choice:** The adapter retries, not the SDK: 8 s per attempt, body included, one immediate retry, only after a dropped connection or a 5xx. A timeout, 4xx or bad reply is not retried. After 3 failures in a row the LLM is skipped for 60 s, in memory; a reply that arrived (refusal, malformed, unknown id) resets the count. Fallback answers gain `fallbackReason` with one extra reason, `unavailable`, and `source: 'keywords'` becomes `'fallback'`. One table holds every failure rule (docs/agent.md section 4). Replaces D17.
- **Why:** The pause stops a dead API from costing every request the wait. Any user can make the model refuse, so counting refusals would let one user switch the agent off for everyone. A timeout is not retried because an API that took 8 s once rarely answers faster, and a second wait doubles the GET's delay. `unavailable` keeps a 5xx from being called `timeout`. One table keeps docs, code and tests aligned. Trade-offs: worst case 16 s, when a 5xx comes late and the retry then hangs; no single probe, so requests at the end of a pause may all go through; a 4xx counts toward the breaker, safe only because `toWellFormed` closes the one 400 a user could cause (a lone surrogate in the goal text), and whether it should stay is not settled.
- **Agent's role:** Claude Code read src/agent and the failure-auditor definition and proposed the plan. My task said 8 s per call; it proposed per attempt and the extra reason, and I took both and the breaker rule. I overruled nothing. The failure-auditor then found gaps fixed before the commit: the SDK's connect timeout, the lone surrogate, and a pause a late failure could extend.
- **Commits:** 690740b · **Looking back:** The rules live in `src/agent/failure-policy.ts` and `src/agent/circuit-breaker.ts`, each with a test in `tests/agent/`.
### D19. Fault injection simulates failures at the fetch level, behind ALLOW_FAULTS=1
- **When:** day 4 · **Area:** error handling
- **Context:** The fail-safe layer (D18) could only be exercised from tests, so a reviewer could not trigger a failure on the running service. My task asked for an `x-fault` header (timeout, malformed, refusal, unknown_skill, slow), active only with `ALLOW_FAULTS=1`, plus `source` and `fallbackReason` examples in `/docs`.
- **Options considered:** Simulate with a fake outcome at the port or a simulated `fetch` under a second SDK client. Keep D13's two routes or fold them into one. `slow`: headers at once and a stalled body, or a delay before any response. With no key: answer `no_key` or let a fault skip the key check. Breaker: the real shared one or none for faulted requests.
- **Choice:** A second client whose `fetch` returns the simulated failure, so the SDK, abort, retry policy, validator and `judgeMessage` run unchanged and the real model is never called. Two routes stay. `slow` sends headers at once and stalls the body until the 8 s abort (`timeout`); `timeout` sends nothing. With no key a faulted request answers `no_key`. The breaker is the real one. The header is in the route schema and `/docs` only when faults are on (a bad value is a 400), and faulted log lines carry `injectedFault`.
- **Why:** A fault that skips the SDK and validator would test a copy of the failure path. Two routes keep the examples on the mapping route (D13). Without a key the agent is off, so there is nothing to fail. The shared breaker makes the pause demonstrable: three `timeout` requests, then one without the header gives `circuit_open`. Trade-offs: while faults are on, that pause hits every request for 60 s; a faulted malformed, refusal or unknown_skill reply resets the real failure count; `timeout` and `slow` cost the real 8 s (docs/agent.md section 8).
- **Agent's role:** Claude put the routes, `slow` and no-key questions to me with a recommendation each; I took all three and approved the plan. Claude proposed the fetch-level simulation, the shared breaker, the schema-only header and `injectedFault`. The failure-auditor and idiom-reviewer found gaps fixed before the commit: the undocumented breaker side effect, a simulated request id set on every fault, and two log lines lacking `injectedFault`.
- **Commits:** 90e16bf · **Looking back:** The simulated fetch is `src/agent/simulated-fault-fetch.ts`, with a test in `tests/agent/`.
### D20. The UI bundles data/skills.json for skill names instead of a skills route
- **When:** day 5 · **Area:** interface
- **Context:** The profile and gap forms need skill pickers, and gap warnings name skills. No route lists skills, the API answers with ids only, and this task allowed no new backend routes.
- **Options considered:** Bundle the read-only data/skills.json into the UI build; numeric skill ids only; a new GET /skills route.
- **Choice:** `web/` imports data/skills.json at build time (`web/src/lib/bundled-skills.ts`), and a small Zod schema in `skill-catalog.ts` validates it and throws on a malformed file. Pickers, the saved profile, targets and warnings show names; an id the file lacks reads "skill 999".
- **Why:** A new route broke the no-new-routes rule, raw ids like 1336 would make the demo unreadable, and the file is 6.8 KB of read-only input with no new server code. Trade-offs: a second exception to "the UI talks to the service only through the HTTP API" (after D9); names can drift if the service runs with a different skills.json than the UI was built with; a bad file fails on page load. A test checks the bundle: 100 skills, each id once, every parent exists.
- **Agent's role:** Claude found that nothing lists skills, put the three options to me with the bundle as its recommendation and flagged the architecture exception. I accepted it unchanged. Claude wrote the catalog and its tests test-first.
- **Commits:** 90e16bf · **Looking back:** The bundle is `web/src/lib/bundled-skills.ts`, checked by `tests/web/lib/skill-catalog.test.ts`.

### D21. The UI asks the API about the agent: a status route, and `agent=off` on goal mapping
- **When:** day 5 · **Area:** interface
- **Context:** The UI needs a "Use agent" toggle that is disabled when there is no key, and a "Simulate failure" select shown only when faults are allowed. No route told a client either fact, and goal mapping used the agent whenever a key was set, so the toggle had nothing to switch.
- **Options considered:** Add `GET /agent/status`, or send the UI a build-time flag. Toggle off: the server skips the agent, or the UI hides the agent's answer. Toggle off reuses `no_key`, or gets its own `fallbackReason`.
- **Choice:** `GET /agent/status` answers `{ agentEnabled, faultsAllowed }`. `GET /skill-profiles/:id/goal-mapping?agent=off` makes the matcher answer with the new reason `not_requested`: no LLM call, no breaker use, no log line, and a valid `x-fault` is ignored. `/agent` joins the vite proxy list.
- **Why:** Both facts are runtime settings of the service, so only the service can state them. Skipping the agent on the server keeps the badge and reason true: an agent answer that was hidden would still cost a call and could trip the breaker. `no_key` would say something false, so `not_requested` is a separate reason. Trade-offs: a new route and an eighth reason in the contract; the UI cannot tell "no key" from "status unreachable" except by the note it shows.
- **Agent's role:** My task named `/agent/status`, which did not exist, and a toggle with no server meaning. Claude Code found both gaps while planning and put four questions to me with a recommendation each; I took all four and approved the plan. It built the server side test-first, and the failure-auditor found a stale example count, a weak breaker assertion and a missing null-agent case, fixed before the commit.
- **Commits:** 4453803 · **Looking back:** `GET /agent/status` is `src/http/routes/agent-status.ts`, and `not_requested` is set in `src/agent/map-goal.ts`.

## Anything else
- Written after their code: the code commits for D10 (83059a9), D15 (4c25913), D16 and D17 (403ad87), D18 (d6e5843), D19 (5f2e943), D20 (90349ff) and D21 (4231293) carry another decision's trailer or none, so "Commits" lists only the commits whose trailer names the entry. D18 replaces D17's call budget: the code no longer has one.
