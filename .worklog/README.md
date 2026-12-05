# Work log

Record the decisions that shaped your solution, and why you made them. Pick real choices you had to weigh, not every small step. Judges and reviewers read this alongside your code, demo and agent files.

Keep it short: a few lines per field is enough. Don't put your name or other personal details in this file.

## Linking decisions to your git history

Every decision must be traceable in your commits. Follow these three rules:

1. **Give each decision an ID**: `D1`, `D2`, `D3`, and so on, in the order you make them.
2. **Log it when you make it.** Add the entry to this file in the same commit as the first code that carries the decision out, or in an earlier commit. Don't write the log at the end.
3. **Tag every commit that carries the decision out** with a trailer on the last line of the commit message:

   ```
   Add retry wrapper for outbound HTTP calls

   Decision: D4
   ```

   A commit that carries out more than one decision gets one trailer line per decision.

Don't squash, rebase or force-push your history, because that removes the link between this log and your code.

Check your links before you submit:

```
git log --grep="Decision: D4" --oneline
git log --oneline -- .worklog/README.md
```

The first command should list the commits for that decision. The second should show this file growing over the five days, not appearing in one commit at the end.

## About your build

|                                 |                                                                           |
| ------------------------------- | ------------------------------------------------------------------------- |
| Stack you built in              | TypeScript (Node.js)                                                      |
| Interface (API, CLI, UI, other) | HTTP API with OpenAPI docs, thin Svelte UI                                |
| Coding agent(s) and model(s)    | Claude Code (Opus 5.5, Sonnet 5.5)                                        |
| LLM used in the agent feature   | Claude Haiku 5.5 (goal mapping), Claude Sonnet 5.5 (plan personalization) |
| Extensions built, if any        |                                                                           |

## Decisions

Copy the block below once per decision.

### D1. Build in TypeScript on Node.js, not Python

- **When:** day 1
- **Area:** tooling
- **Context:** From my PHP home stack, the Close tier allows TypeScript (Node.js) or Python. Both are scored the same way.
- **Options considered:** TypeScript on Node.js with Fastify; Python with FastAPI.
- **Choice:** TypeScript on Node.js 26 with Fastify and Zod.
- **Why:** Idiom is scored, and I review Node code faster and more critically than Python, so I can check the agent's output properly in three days. Trade-off: less new-stack learning for me.
- **Agent's role:** I had Claude read the starter kit and compare both stacks against the scoring rules. I made the call.
- **Commits:** 53c5c3b
- **Looking back:**

### D2. Deterministic core, with the LLM as an optional layer

- **When:** day 1
- **Area:** architecture
- **Context:** The agent feature is judged partly on what happens when an LLM call fails, and the skill graph has no prerequisites, levels or effort.
- **Options considered:** the LLM generates the whole path; a deterministic planner with an LLM layer that personalizes it.
- **Choice:** Gap, ordering and progress are pure functions. Claude maps goals and personalizes plans behind one interface, with a deterministic fallback.
- **Why:** All five capabilities work without the API, failures degrade to a labeled baseline instead of an error, and the domain is testable offline. Trade-off: two implementations of the planner interface.
- **Agent's role:** I had Claude (in chat, during planning) research the brief and propose an architecture. It suggested a deterministic core with the LLM as an optional layer. I accepted it because the app keeps working when the API fails or there's no key. Claude Code implements it from day 1.
- **Commits:** 49d4b97, 703f178
- **Looking back:**

### D3. HTTP API first, thin UI last

- **When:** day 1
- **Area:** interface
- **Context:** Any interface is allowed, and the video must show all five capabilities clearly.
- **Options considered:** CLI only; HTTP API plus a thin UI; a full single-page app. For the UI itself: Svelte or Vue.
- **Choice:** Fastify API with OpenAPI docs first, a thin Svelte UI.
- **Why:** The API is testable with app.inject and demoable through Swagger if time runs out; a UI makes the video easier to follow. Svelte over Vue because I'm currently doing a deep dive into Svelte 5 and I'm sure there's much to learn from the generated code. Trade-off: UI polish comes last.
- **Agent's role:** Claude (chat) proposed an API-first build with a thin Vue UI. I overruled the framework and chose Svelte for learning purposes. Claude Code will build the UI on day 3.
- **Commits:** 53c5c3b
- **Looking back:**

### D4. Keep secrets out of the agent's reach in layers

- **When:** day 1
- **Area:** agent setup
- **Context:** No secret may reach the repo, the logs or stored data, and Claude Code transcripts keep whatever the agent reads in plain text.
- **Options considered:** .gitignore plus instructions in AGENTS.md; enforcement through permissions, the sandbox and env-var hiding.
- **Choice:** Deny rules for .env, sandbox read denial, ANTHROPIC_API_KEY hidden from sandboxed commands, the key only in .env loaded by the app, gitleaks pre-commit hook, added with the scaffold.
- **Why:** Each layer closes a path the others leave open, per Proxify's canary tests. Trade-off: Claude cannot run the app against the real API, so I run live checks myself.
- **Agent's role:** Claude wrote the settings and hooks from my spec; I reviewed each file and ran the canary test. A Claude Code review pass found gaps in the hooks (unprotected files, fail-open guards); I had them fixed and re-checked.
- **Commits:** 3830030, 8040c6f, ef8d95c
- **Looking back:**

### D5. SQLite via Drizzle for storage

- **When:** day 1
- **Area:** data
- **Context:** Skill profiles, goals and progress need storing, and the app must run with no API key and no services to host.
- **Options considered:** Drizzle on better-sqlite3 (embedded SQLite file); Drizzle on Node 26's built-in node:sqlite; a PostgreSQL server.
- **Choice:** SQLite through Drizzle, with better-sqlite3 as the driver.
- **Why:** It works offline with no setup, and reviewers can run and demo it after a plain pnpm install. Schema and queries are typed TypeScript, which suits a stack where idiom is scored. better-sqlite3 is synchronous and :memory: databases need no cleanup, so database tests run in milliseconds. I took better-sqlite3 over node:sqlite by default, mainly for Drizzle support: it has years of production use and good documentation, while node:sqlite is newer and I am not sure how stable it is with the Drizzle version in use. Trade-off: one writer at a time, and a native module to build.
- **Agent's role:** I specified SQLite with Drizzle in AGENTS.md. I had Claude Code wire it up with better-sqlite3 and check it loads on Node 26 (it does, 13.2.0); it named node:sqlite as the fallback. Nothing was overruled.
- **Commits:** 4451d8e
- **Looking back:**

## Anything else

Optional: known limitations, shortcuts you took because of the five-day window, or what you'd build next.
