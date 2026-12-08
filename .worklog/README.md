# Work log

Record the decisions that shaped your solution, and why you made them. Pick real choices you had to weigh, not every small step. Judges and reviewers read this alongside your code, demo and agent files.

Keep it short: a few lines per field is enough. Don't put your name or other personal details in this file.

## About your build

|                                 |                                                                           |
| ------------------------------- | ------------------------------------------------------------------------- |
| Stack you built in              | TypeScript (Node.js)                                                      |
| Interface (API, CLI, UI, other) | HTTP API with OpenAPI docs, thin Svelte UI                                |
| Coding agent(s) and model(s)    | Claude Code (Opus 5.5, Sonnet 5.5)                                        |
| LLM used in the agent feature   | Claude Haiku 5.5 (goal mapping), Claude Sonnet 5.5 (plan personalization) |
| Extensions built, if any        |                                                                           |

## Decisions

### D1. Build in TypeScript on Node.js, not Python

- **When:** day 1
- **Area:** tooling
- **Context:** From my PHP home stack, the Close tier allows TypeScript (Node.js) or Python. Both are scored the same way.
- **Options considered:** TypeScript on Node.js with Fastify; Python with FastAPI.
- **Choice:** TypeScript on Node.js 26 with Fastify and Zod.
- **Why:** Idiom is scored, and I review Node code faster and more critically than Python, so I can check the agent's output properly in three days. Trade-off: less new-stack learning for me.
- **Agent's role:** I had Claude read the starter kit and compare both stacks against the scoring rules. I made the call.
- **Commits:** 53c5c3b

### D2. Deterministic core, with the LLM as an optional layer

- **When:** day 1
- **Area:** architecture
- **Context:** The agent feature is judged partly on what happens when an LLM call fails, and the skill graph has no prerequisites, levels or effort.
- **Options considered:** the LLM generates the whole path; a deterministic planner with an LLM layer that personalizes it.
- **Choice:** Gap, ordering and progress are pure functions. Claude maps goals and personalizes plans behind one interface, with a deterministic fallback.
- **Why:** All five capabilities work without the API, failures degrade to a labeled baseline instead of an error, and the domain is testable offline. Trade-off: two implementations of the planner interface.
- **Agent's role:** I had Claude (in chat, during planning) research the brief and propose an architecture. It suggested a deterministic core with the LLM as an optional layer. I accepted it because the app keeps working when the API fails or there's no key. Claude Code implements it from day 1.
- **Commits:** 49d4b97, 703f178, 83059a9, de86fb6, 5d600df, ffb03fb, 9c7257c, fdc12b1, 403ad87, d6e5843

### D3. HTTP API first, thin UI last

- **When:** day 1
- **Area:** interface
- **Context:** Any interface is allowed, and the video must show all five capabilities clearly.
- **Options considered:** CLI only; HTTP API plus a thin UI; a full single-page app. For the UI itself: Svelte or Vue.
- **Choice:** Fastify API with OpenAPI docs first, a thin Svelte UI.
- **Why:** The API is testable with app.inject and demoable through Swagger if time runs out; a UI makes the video easier to follow. Svelte over Vue because I'm currently doing a deep dive into Svelte 5 and I'm sure there's much to learn from the generated code. Trade-off: UI polish comes last.
- **Agent's role:** Claude (chat) proposed an API-first build with a thin Vue UI. I overruled the framework and chose Svelte for learning purposes. Claude Code will build the UI on day 3.
- **Commits:** 53c5c3b

### D4. Keep secrets out of the agent's reach in layers

- **When:** day 1
- **Area:** agent setup
- **Context:** No secret may reach the repo, the logs or stored data, and Claude Code transcripts keep whatever the agent reads in plain text.
- **Options considered:** .gitignore plus instructions in AGENTS.md; enforcement through permissions, the sandbox and env-var hiding.
- **Choice:** Deny rules for .env, sandbox read denial, ANTHROPIC_API_KEY hidden from sandboxed commands, the key only in .env loaded by the app, gitleaks pre-commit hook, added with the scaffold.
- **Why:** Each layer closes a path the others leave open, per Proxify's canary tests. Trade-off: Claude cannot run the app against the real API, so I run live checks myself.
- **Agent's role:** Claude wrote the settings and hooks from my spec; I reviewed each file and ran the canary test. A Claude Code review pass found gaps in the hooks (unprotected files, fail-open guards); I had them fixed and re-checked.
- **Commits:** d6c6541, 3830030, 8040c6f, ef8d95c

### D5. SQLite via Drizzle for storage

- **When:** day 1
- **Area:** data
- **Context:** Skill profiles, goals and progress need storing, and the app must run with no API key and no services to host.
- **Options considered:** Drizzle on better-sqlite3 (embedded SQLite file); Drizzle on Node 26's built-in node:sqlite; a PostgreSQL server.
- **Choice:** SQLite through Drizzle, with better-sqlite3 as the driver.
- **Why:** It works offline with no setup, and reviewers can run and demo it after a plain pnpm install. Schema and queries are typed TypeScript, which suits a stack where idiom is scored. better-sqlite3 is synchronous and :memory: databases need no cleanup, so database tests run in milliseconds. I took better-sqlite3 over node:sqlite by default, mainly for Drizzle support: it has years of production use and good documentation, while node:sqlite is newer and I am not sure how stable it is with the Drizzle version in use. Trade-off: one writer at a time, and a native module to build.
- **Agent's role:** I specified SQLite with Drizzle in AGENTS.md. I had Claude Code wire it up with better-sqlite3 and check it loads on Node 26 (it does, 13.2.0); it named node:sqlite as the fallback. Nothing was overruled.
- **Commits:** 4451d8e, de86fb6

### D6. One root package, unprefixed routes and an explicit dev proxy

- **When:** day 2
- **Area:** tooling
- **Context:** The Svelte UI needs its own build and a dev server that can reach the API, and the API's routes (`/health`, `/docs`) have no prefix.
- **Options considered:** One root package.json, or a pnpm workspace with web/ as its own package. Unprefixed API routes with an explicit proxy list in Vite, or the API under `/api` with one proxied prefix. `concurrently` or `pnpm run --parallel` to start the API and the UI together.
- **Choice:** One root package; web/ has no package.json of its own. Routes stay unprefixed, and the proxied paths live in one constant in `web/vite.config.ts`. `pnpm dev` runs `dev:api` and `dev:web` through `concurrently`.
- **Why:** A UI that only talks to the API over HTTP doesn't need its own package, and one install, one lockfile and one CI pipeline save time. `pnpm run --parallel` was judged unreliable in a single-package repo, so `concurrently` runs both. Trade-off: every route the browser calls must be added to the proxy list by hand.
- **Agent's role:** Claude proposed all three choices in its plan, including `concurrently` over `pnpm run --parallel`. I accepted its suggestions without changes.
- **Commits:** 1f22e56

### D7. Fastify serves the built UI itself, with no separate client app

- **When:** day 2
- **Area:** architecture
- **Context:** The thin Svelte UI needs a way to reach the browser, and the API already owns `/health` and `/docs`.
- **Options considered:** A monorepo with an API app and a separate SvelteKit client app; Fastify serving the Vite build through `@fastify/static` with `wildcard: false` (one route per built file); the same plugin with a catch-all route and an index.html fallback for unknown paths.
- **Choice:** `@fastify/static` with `wildcard: false`, registered last so file routes never shadow `/docs` or the API. A missing `web/dist` logs one warning and the API runs without the UI. No SPA fallback.
- **Why:** A monorepo with a SvelteKit client broadens scope and complexity, and this task is time-bound. Per-file routes leave no catch-all that could collide with `/docs`. One page with no client routing doesn't need a fallback (Claude's reasoning, which I accepted). Trade-off: the API reads the file list once at start-up, so it must restart after every `pnpm build`.
- **Agent's role:** Claude proposed `wildcard: false`, the last registration, the warning-only behavior and no fallback. I accepted them without changes. The monorepo with SvelteKit was my own alternative, and I rejected it.
- **Commits:** 1f22e56

### D8. Security headers on the UI files only, through setHeaders

- **When:** day 2
- **Area:** security
- **Context:** Once Fastify serves the built UI, the page needs browser-side protections, and the API sent no security headers at all.
- **Options considered:** `setHeaders` in `@fastify/static`, so only UI files get headers; `@fastify/helmet` on every response, which is a new dependency; no headers.
- **Choice:** UI files get a CSP (`default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'`), `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin`. API JSON and `/docs` get none.
- **Why:** It adds no dependency, and the strict CSP fits because the built `index.html` has no inline script or style. `/docs` already sends its own CSP from Swagger, so it stays out of this policy. Tests check that the headers are present on UI files and absent from `/health` and `/docs`. Trade-off: API responses stay without these headers until `@fastify/helmet` is added. I haven't checked the page in a browser under this CSP yet.
- **Agent's role:** Claude raised the missing headers in a code review and proposed the `setHeaders` approach, with the two options above. I accepted it without changes.
- **Commits:** 1f22e56

### D9. The UI parses /health with the API's own Zod schema

- **When:** day 2
- **Area:** architecture
- **Context:** The UI calls `/health` and must check the response before trusting it. My first version did that with a hand-written type guard in `web/`, which is a second copy of the API's contract.
- **Options considered:** A hand-written type guard in `web/`; sharing the Zod schema from `src/http/schemas/`; generating a typed client from the OpenAPI document.
- **Choice:** The response schema lives in `src/http/schemas/health.ts`, which imports only Zod. The route uses it and `web/src/lib/health.ts` parses with it.
- **Why:** One schema means a change to the response shape fails typecheck or tests in both places, and the hand-written guard that a review flagged is gone. I accepted two trade-offs: Zod ships in the UI bundle (97 kB, 32 kB gzipped), and `web/` now imports from `src/http/schemas/`, which is an exception to "the UI talks to the service only through the HTTP API". The schema file stays free of server code so nothing else leaks into the bundle. A generated client was too much machinery for one endpoint.
- **Agent's role:** The idiom review flagged the guard as a duplicate contract. I asked for the review findings to be fixed, and Claude's plan moved the schema into `src/http/schemas/`. I approved that plan without changes.
- **Commits:** 1f22e56

### D10. Domain rules: a 0 to 4 level scale, a hand-written prerequisite overlay and fixed effort constants

- **When:** day 2
- **Area:** domain
- **Context:** The skill graph is a taxonomy with no levels, prerequisites or effort, and the path must work with no API key. The rules had to be fixed in docs/domain.md before any domain code is written test-first.
- **Options considered:** Levels: five string names, or integers 0 to 4 with none as 0. Prerequisites: every category parent as a hard prerequisite, or hard edges only from a hand-written overlay with parents as a soft hint. Effort: flat hours per skill, fixed hours per level step with a transfer discount, or an LLM estimate.
- **Choice:** One integer scale 0 to 4, with 0 never stored. Hard prerequisites only from `data/skill-overlay.json` (16 entries, 17 edges); parents give a soft sort preference, a transfer discount and a warning. Effort is 8, 16, 32 and 64 hours per level step, minus 25% when the parent is known or 15% when a sibling is known (level 2 or more), rounded once per skill.
- **Why:** Integers compare and subtract, and the five names are labels on the same scale. The data shows parents are not prerequisites (Next.js sits under Node.js but needs React.js), so only written edges may block. Constants keep paths reproducible and testable offline, and the LLM can refine them later. Trade-offs: the hours and discounts are estimates I accepted, not measurements; with 17 edges, most of the 100 skills have no overlay prerequisite.
- **Agent's role:** I asked Claude Code to list candidate cross-branch prerequisite edges from the real skill IDs and wait for my pick. It proposed 20 candidates with 23 edges between them; I kept 17 edges and dropped 6: OpenAI API -> REST API, FastAPI -> REST API, Microservices -> REST API, Microservices -> Docker, Data Engineering -> Python and Docker -> Linux, using the rule that an edge must be a hard prerequisite. Claude then updated the spec to match the overlay. My plan input fixed the structure (level names, parents as soft edges, a hand-written overlay, ordering and diff fields), while Claude chose the numbers (hours, the two discounts, the 250-hour warning), took the overlay file name from AGENTS.md instead of the plan input, and wrote the rules for the gaps. A subagent reviewed the spec twice and Claude fixed the ambiguities it found; I approved the plan without changes.
- **Commits:** 83059a9, b21a354, 360cda2, d7b3183, 4759105, 5d600df

### D11. Skill graph: a pure builder in the domain, file reading outside it, and its own error for skills.json

- **When:** day 2
- **Area:** architecture
- **Context:** The skill graph module has to load and validate data/skills.json at start-up and merge the overlay. The lint rules ban `node:fs` in `src/domain`, and docs/domain.md said every start-up failure throws `InvalidOverlayError`, which would mislabel a duplicate skill ID.
- **Options considered:** Read the files inside `src/domain` through static JSON imports; relax the lint rule for one file; a pure `buildSkillGraph` in `src/domain` with a thin file reader outside it. For skills.json failures: reuse `InvalidOverlayError`, or add `InvalidSkillGraphError`.
- **Choice:** `buildSkillGraph(skillsJson, overlayJson)` in `src/domain` does all validation and the lookups. `src/load-skill-graph.ts` reads and parses the two files and runs at start-up, so a broken file stops the service. skills.json problems throw `InvalidSkillGraphError`, overlay problems `InvalidOverlayError`, and both list the problems they find in one pass.
- **Why:** The domain stays free of I/O, so every rule is tested with inline data and no files, and the lint boundary stays as written. JSON imports would fix file paths inside the domain and leave read errors untestable, and the lint rule is config I do not change without asking. A separate error tells you which file to fix. Trade-off: two modules instead of one, and the spec text had to change.
- **Agent's role:** My instruction said to build the module in `src/domain`. Claude found the lint ban while planning, proposed the split and the new error, and flagged the split as a deviation from "in src/domain". I approved the plan without changes.
- **Commits:** b21a354, 360cda2, d7b3183, 4759105

### D12. Test-first for all new code, with a strict red step

- **When:** day 2
- **Area:** testing
- **Context:** AGENTS.md required test-first for domain logic only, and Claude Code wrote code before its tests.
- **Options considered:** Keep test-first for the domain only; leave it to the agent per task; test-first for all new code with a strict red step; the same plus a DOM test setup (jsdom or Playwright) so Svelte components get tests.
- **Choice:** Every feature and bug fix under src/ and in web/src/lib starts with a failing test, run alone, whose failing output is shown in the session before the code. It must fail on the behavior under test, not on a typo, a bad import or a type error, so new code gets a stub with a wrong return value first. Green is the least code that passes, and the code is fixed, not the test. Test and code land in the same commit, and tests run offline. LLM features are built in a fixed order: fallback, Zod schema and validator, the call against a canned response, one fault-injection test per failure mode (it asserts the fallback result and the one log line). The first LLM feature creates the fault fetch, and docs/agent.md is written before any src/agent work. Each new prompt ships eval cases and offline canned-output tests; pnpm eval stays outside the loop and the human runs it. Svelte components are not unit-tested; their logic lives in web/src/lib.
- **Why:** A test that passes before the code exists proves nothing, so the red output is the evidence that it checks something. Test and code in one commit keep pnpm test green at every commit. A written rule applies the same way in every session, which per-task judgment does not. I rejected a DOM test setup because it adds a dependency and test config for little gain on a thin UI. Trade-off: markup and styling are checked by pnpm typecheck and by eye, not by tests.
- **Agent's role:** I wrote the rule alone, after Claude Code wrote code before its tests. Claude did not propose or draft it, so nothing was overruled. Claude Code follows it from now on.
- **Commits:** 2649ad3

### D13. Goal mapping and path as two routes, with the no-LLM matching rules specified in docs/domain.md

- **When:** day 3
- **Area:** architecture
- **Context:** The learning path needed the goal templates as the no-LLM goal mapping. The gap analysis route takes its targets in the body, and docs/domain.md section 6 said the matching rules would live in docs/agent.md, which does not exist yet. AGENTS.md says that file must exist before any work in src/agent.
- **Options considered:** Routes: two (a path route with targets in the body, and a goal-mapping route for the stored goal text), or one route with optional targets that maps the stored goal when none are sent and needs a rule for "no template matches". Spec: the rules in docs/domain.md with the code in src/domain, or write docs/agent.md first and put the fallback in src/agent.
- **Choice:** Two routes. `POST /skill-profiles/:id/learning-path` takes `{ targets, excludedSkillIds }` like gap analysis. `GET /skill-profiles/:id/goal-mapping` answers `{ templateId, targets }`, or `{ templateId: null, targets: [] }` when nothing matches. The matching rules (normalize, whole-word keywords, score, tie-breaks) are in docs/domain.md section 6, and the code is pure functions in src/domain.
- **Why:** Mapping and path stay separate, so the LLM mapper and the LLM personalizer later each replace the fallback of one route, not both behind one request. Matching is deterministic, so it needs no agent design before any LLM call exists, and with nothing under src/agent the failure-auditor has nothing to audit. Trade-off: the path route does not read the stored goal itself, so a client passes the targets it got from the mapping route; docs/agent.md and the fault fetch wait for the LLM work.
- **Agent's role:** I had Claude plan the learning path. It put both questions to me and recommended the two routes and the domain.md spec; I took both unchanged and approved the plan as written. Claude chose the keyword table, the tie-break order and fast-check for the property test, which I installed.
- **Commits:** ffb03fb

### D14. Progress as a state derived from the profile, with path versions stored as JSON snapshots

- **When:** day 3
- **Area:** domain
- **Context:** The progress check has to tell when a step is done, what comes next and what changes when the goal changes. docs/domain.md section 9 had the version and diff types but not where a version lives or what triggers a replan, and example 2 needs two marks and one diff.
- **Options considered:** Marking done: flip a derived state and replan only when the goal is posted again, or replan and store a version on every mark. The diff's before-values: the old version as it stands at replan time, or as first planned. Storage: one JSON snapshot per version, or normalized tables for steps, requirers and warnings.
- **Choice:** A step is done when the profile level of its skill is at least its target level, and no progress is stored. Marking done sets the level to the larger of the current and target levels and keeps the years. Posting the goal replans and stores a new version, or answers 200 with an empty diff and stores nothing when the plan is identical. The before-values describe the old version as it stands at replan time (example 2: 270 to 266 h, next step 75 to 75). A version is stored once as JSON (steps and warnings), keyed by profile and version number, and parsed with the domain schema on read.
- **Why:** The version list grows only when I post a goal, so a replan is one visible event and example 2 reads as written: two marks, one diff. Marking stays cheap, and the stored hours stay as planned until the next replan. The before-values show what the replan itself changes, and they match what the progress route showed just before it. A version is written once and read whole, and no query looks inside it, so JSON avoids four or five tables; the CHECKs and the parse on read guard its shape. Trade-offs: a discount a finished skill gives its siblings shows only at the next replan, and the stored steps cannot be queried one by one.
- **Agent's role:** I had Claude plan the progress check. It put the two questions to me with a recommendation each, and I took both unchanged and approved the plan as written. Claude proposed the JSON storage and the four routes (201 when a version is stored, 200 when nothing changed) in that plan, and I approved them with it.
- **Commits:** 9c7257c

### D15. A failing database close after a failed start-up: throw both errors in one AggregateError

- **When:** day 4
- **Area:** error handling
- **Context:** `createService` opens the database before it migrates and builds the app. The catch that closes it after a failed start-up (040f406) let a failing close replace the migration or build error, so the real cause of the failed start was hidden.
- **Options considered:** Leave it, so the close error replaces the start-up error; log the close error and rethrow the original; throw an `AggregateError` of both.
- **Choice:** `AggregateError([startUpError, closeError], 'Start-up failed and the database did not close')`, start-up error first. If the close succeeds, the original error is rethrown unchanged.
- **Why:** Neither error is lost and the start-up error keeps its own stack. No logger exists at that point (the app is not built when the migration or `buildApp` fails), so logging the close error had no clean place. It is the standard JS type for carrying several failures, and `describeStartupError` needed no change because `util.inspect` prints the message and every inner error with its stack. Trade-off: the thrown error is no longer the original, so a caller that checks its type must look inside `errors`.
- **Agent's role:** Claude raised the gap and two options (an `AggregateError`, or log the close error and rethrow the original) and left the call to me. I chose the `AggregateError` and told it to build it test-first. idiom-reviewer pointed out that the choice belonged in this log.
- **Commits:** 4c25913, 7066311
- **Looking back:**

### D16. Goal mapping runs on Claude Haiku 5.5 at low effort, with a 2048 token cap

- **When:** day 4
- **Area:** LLM integration
- **Context:** Goal mapping reads a free-text goal and picks one of five goal templates, with targets from the 100-skill catalog. It runs inside `GET /skill-profiles/:id/goal-mapping`, so a person waits on it, and every request to it costs a call, because nothing is cached. The keyword matcher answers whenever the call fails.
- **Options considered:** Haiku 5.5 or Sonnet 5.5 as the model; effort `low` or the model's default; a cap of 2048 output tokens or a larger one.
- **Choice:** `claude-haiku-5-5`, effort `low`, `max_tokens` 2048, all constants in `src/config.ts`. The request sets no temperature, top_p, top_k or forced `tool_choice`.
- **Why:** Latency, because the call sits inside a GET. Cost, because every request to the route costs a call. And a small task: picking a template from a known catalog is a short classification, the validator rejects any template or skill id that does not exist, and the eval cases will measure the picks once `pnpm eval` has run. The cap is 2048 because Haiku 5.5 thinks by default and thinking counts against it, so a tight cap could cut the reply off. Trade-off: a smaller model may pick wrongly on a vague goal, and the person edits the suggestion. I have not run `pnpm eval` with a key yet, so the choice is not measured.
- **Agent's role:** I named Haiku in my request. Claude Code proposed effort `low` and the 2048 cap in its plan, and I approved the plan and took the settings as built.
- **Commits:** 403ad87, 36750a9
- **Looking back:**

### D17. One abort budget for the whole Claude call: the timeout per attempt multiplied by the number of attempts

- **When:** day 4
- **Area:** error handling
- **Context:** The SDK's timeout (10 s per attempt, one retry) stops when the response headers arrive, and the SDK obeys a `Retry-After` header of any length. The failure-auditor showed that a long `Retry-After`, or a body that stalls after the headers, could keep the GET waiting for minutes.
- **Options considered:** Keep the SDK's timeout and retries as they are; turn the retries off; one abort signal for the whole call, derived from the settings; a separate budget setting.
- **Choice:** `AbortSignal.timeout(timeout × (retries + 1))` on every call, 20 s with the defaults. It also ends the sleep before a retry and the read of the body. A call that runs out of it is a `timeout` failure and the keyword matcher answers.
- **Why:** It bounds the GET at 20 s, keeps the retry for a 5xx or a dropped connection, and adds no setting that could disagree with the other two. Trade-offs: a 429 whose `Retry-After` is longer than the budget is logged `timeout` with no request id, not `rate-limited`, and that header still holds the GET for the whole 20 s before the keywords answer. I accept both.
- **Agent's role:** The failure-auditor, a Claude Code subagent, found the unbounded wait. Claude Code proposed the budget and built it test-first, with a fault test for each way to spend it, and I took it as built.
- **Commits:** 403ad87, 36750a9
- **Looking back:** Replaced by D18

### D18. The agent layer fails safely: its own retry policy, and a breaker that a reply from the model never trips

- **When:** day 4
- **Area:** error handling
- **Context:** D17 bounded the whole Claude call at 20 s and left the retries to the SDK. A dead API still cost every request the full wait, and a response could not say why the keyword matcher answered. My task asked for 8 s per call, one retry only on a network error or a 5xx, a pause after 3 failures in a row, and a `fallbackReason` on every fallback answer.
- **Options considered:** one 8 s budget for the whole call, retries included, or 8 s per attempt; retrying a timeout or not; a breaker that counts every failure or only those that are not a reply from the model; the six reasons I listed, or one more for failures that are neither a timeout nor a bad reply.
- **Choice:** The adapter retries, not the SDK: 8 s per attempt, body included, and one retry at once, only after a dropped connection or a 5xx. A timeout, a 4xx and a bad reply are not retried. After 3 failures in a row the LLM is skipped for 60 s, in memory; a reply that arrived (refusal, malformed, unknown id) resets the count. Fallback answers gain `fallbackReason`, with one extra reason, `unavailable`, and `source: 'keywords'` is renamed `'fallback'`. One table holds the rules of every failure (docs/agent.md section 4). This replaces D17.
- **Why:** The pause stops a dead API from costing every request the wait. Any user can make the model refuse, so counting a refusal would let one user switch the agent off for everyone. A timeout is not retried because an API that took 8 s once rarely answers faster, and a second wait would double the delay of the GET. `unavailable` keeps a 5xx or a dropped connection from being called a `timeout`. One table keeps the docs, the code and the tests from drifting apart. Trade-offs: the worst case is 16 s, when a 5xx comes late and the retry then hangs; the breaker has no single probe, so requests at the end of a pause may all go through; a 4xx counts toward the breaker, which is safe only because `toWellFormed` closes the one 400 a user could cause (a lone surrogate in the goal text), and whether it should stay is not settled.
- **Agent's role:** Claude Code read src/agent and the failure-auditor definition and proposed the plan. My task said 8 s per call; it proposed 8 s per attempt and the extra reason, and I took both, and the breaker rule, as its recommended options and approved the plan. I overruled nothing. The failure-auditor, a Claude Code subagent, then found gaps that were fixed before the commit: the SDK's own connect timeout, a lone surrogate in the goal text that could trip the breaker for everyone, and a pause that a late failure could extend.
- **Commits:** d6e5843, 690740b
- **Looking back:**

## Anything else

- D10 was decided in the spec commit 83059a9, before its entry existed, so that commit carries only `Decision: D2`. Every later commit that carries D10 out has the D10 trailer.
- D15 was decided and carried out in 4c25913, before its entry existed, so that commit has no trailer. The commit that adds this entry carries `Decision: D15`, and every later commit that carries D15 out has it too.
- D16 and D17 were decided and carried out in 403ad87, before their entries existed, so that commit carries only `Decision: D2`. The commit that adds these entries carries `Decision: D16` and `Decision: D17`, and every later commit that carries them out has the same trailers.
- D18 was decided and carried out in d6e5843, before its entry existed, so that commit carries only `Decision: D2`. The commit that adds this entry carries `Decision: D18`, and every later commit that carries it out has the same trailer. It replaces D17's call budget: the code no longer has one.
