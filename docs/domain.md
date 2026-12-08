# Domain spec

The rules behind the four deterministic capabilities: skill profile, gap analysis, learning path and progress check. Each is a pure function of its inputs: no I/O, no clock, no network, no LLM. The agent feature (goal mapping, plan personalization) sits on top of this and is specified in docs/agent.md (goal mapping is written; plan personalization is not yet). When an LLM call fails, what this file specifies is what the user sees.

Hours, discounts and thresholds below are editorial estimates, not measurements. They live in one constants module so they change in one place. The LLM layer may refine them per user.

## 1. Level scale

One integer scale, 0 to 4. The plan's "levels 1 to 4" and its none-to-expert enum are the same scale seen two ways: the enum has five names, four of them are stored levels (1 to 4), and "none" is the absence of a level. A level is an integer on the wire and in the database; names (`LEVEL_NAMES`, and `LEVEL_DESCRIPTIONS` for levels 1 to 4, which words the meaning column) are for display, prompts and briefs.

| Level | Name         | Meaning                                               |
| ----- | ------------ | ----------------------------------------------------- |
| 0     | none         | Never stored. A skill with no profile row is level 0. |
| 1     | beginner     | Follows a tutorial; needs help on real tasks.         |
| 2     | intermediate | Ships small features alone with the docs open.        |
| 3     | advanced     | Designs and reviews; debugs without help.             |
| 4     | expert       | Knows the edge cases and trade-offs; can teach it.    |

- Profile writes and goal targets accept 1 to 4. Level 0 is rejected (`InvalidLevelError`); to forget a skill, delete its row. Calculations read an absent skill as 0.
- The set is an `as const` object plus a union type, not a TypeScript `enum` (`erasableSyntaxOnly` forbids it).
- Years of experience are stored per skill (decimal, 0 or more) and shown in the UI. They change no calculation and never set a level.

## 2. Category parents and real prerequisites

data/skills.json is a taxonomy: 100 skills, 40 roots, at most 2 edges deep, each node only `{ id, name, parent_id }`. It has no levels, effort, goals or cross-branch edges.

|             | Category parent (`parent_id`)                              | Prerequisite (overlay)                                    |
| ----------- | ---------------------------------------------------------- | --------------------------------------------------------- |
| Source      | skills.json, read-only                                     | data/skill-overlay.json, hand-written                     |
| Meaning     | "Belongs to this family, usually learned earlier"          | "Needs this skill at `minimumLevel` before going further" |
| Strength    | Soft                                                       | Hard                                                      |
| Used for    | Ordering preference, transfer discount, `family-not-known` | Gap closure, ordering constraint, `excluded-prerequisite` |
| Adds steps? | Never                                                      | Yes, when unmet                                           |

Parents are not prerequisites because the data says so: Next.js sits under Node.js but needs React.js; Kotlin is under Android, Jest and Cypress under JavaScript, Kubernetes and Grafana under DevOps, and nobody must learn those parents first. A hard edge exists only where someone wrote it into the overlay. Siblings are skills with the same non-null parent. Roots have no siblings.

## 3. Overlay file

`data/skill-overlay.json` is ours, so it is camelCase (skills.json keeps the kit's snake_case; the skill graph builder maps it). The example reads: to start RAG, Prompt Engineering and OpenAI API must each be at level 2 or more.

```json
{
  "version": 1,
  "prerequisites": [
    {
      "skillId": 1319,
      "requires": [
        { "skillId": 559, "minimumLevel": 2 },
        { "skillId": 558, "minimumLevel": 2 }
      ]
    }
  ]
}
```

At start-up the service reads and validates the graph and the overlay, and it does not start if either fails. A problem in skills.json throws `InvalidSkillGraphError`; a problem in the overlay throws `InvalidOverlayError`. Both list the problems they find in one pass, with two limits: a row or entry with the wrong shape stops the other checks, and only the first cycle is named:

- skills.json: each row has a positive integer `id`, a non-empty string `name` and a `parent_id` key, null for a root and otherwise a positive integer; ids are unique; every non-null `parent_id` is the id of a skill in the file; the parent links form no cycle (the error names it); the list is not empty. Keys it does not know are ignored, because the file is the kit's.
- Overlay: every `skillId` exists in skills.json; `minimumLevel` is an integer 1 to 4. No skill requires itself; no duplicate entry or requirement; no entry has an empty `requires` list; the edges form no cycle (the error names it). The file has no keys beyond the ones shown, so a typo such as `minimunLevel` fails start-up. An empty `prerequisites` list is valid.
- An edge is **met** when the profile level is at least `minimumLevel`: no step and no ordering needed. Otherwise it is **unmet**: the prerequisite joins the gap with a target of at least `minimumLevel`, and that whole step is ordered first.

Edges in `data/skill-overlay.json`: 16 entries, 17 requirements, all hand-written from the real skill ids. Most join skills the taxonomy keeps under different roots, for example Kubernetes (under DevOps) to Docker. Two stay inside the JavaScript root but in different branches (Next.js, under Node.js, to React.js; Nest.js to TypeScript), and one joins siblings (React Native to React.js). None repeats a parent link. tests/data/skill-data.test.ts pins the list.

| Skill                  | Requires                                         |
| ---------------------- | ------------------------------------------------ |
| Bootstrap 24           | HTML 21 at 1                                     |
| React Native 41        | React.js 9 at 2                                  |
| Postman 74             | REST API 377 at 1                                |
| Kubernetes 88          | Docker 13 at 2                                   |
| Next.js 113            | React.js 9 at 2                                  |
| Tailwind 129           | HTML 21 at 1                                     |
| Nest.js 163            | TypeScript 26 at 2                               |
| Data Engineering 179   | SQL 92 at 2                                      |
| Data Analytics 315     | SQL 92 at 2                                      |
| Machine Learning 385   | Python 75 at 2                                   |
| Prompt Engineering 559 | AI 1336 at 1                                     |
| LangChain 612          | OpenAI API 558 at 1                              |
| GitHub Actions 1183    | Git 233 at 1                                     |
| GitLab 1285            | Git 233 at 1                                     |
| RAG 1319               | OpenAI API 558 at 2, Prompt Engineering 559 at 2 |
| AI Engineering 1574    | Python 75 at 2                                   |

## 4. Skill profile and goal

The Zod schemas are the contract; these types are their `z.infer`. The profile schema lives in src/domain/skill-profile.ts, so its rules stay in the pure domain; src/http/schemas/skill-profile.ts reuses it for the routes and adds the stored `id`. So far the stored goal holds `type` and `text`: the `targets` and `excludedSkillIds` below arrive in the body of each gap analysis request (section 7) and each learning path request (section 8) until goal mapping stores them. The goal templates (section 6) suggest them.

```ts
type SkillId = number;
type Level = 1 | 2 | 3 | 4; // the stored levels; 0 (none) is never stored
type LevelOrNone = 0 | Level;
interface Profile {
  readonly skills: readonly { readonly skillId: SkillId; readonly level: Level; readonly yearsOfExperience: number }[];
  readonly goal: Goal;
  readonly dailyMinutes: number;
}
interface Goal {
  readonly type: 'role' | 'project' | 'stack';
  readonly text: string;
  readonly targets: readonly { readonly skillId: SkillId; readonly level: Level }[];
  readonly excludedSkillIds: readonly SkillId[];
}
```

- `yearsOfExperience` is 0 or more. `dailyMinutes` is 15 to 480 (`minimumDailyMinutes`, `maximumDailyMinutes`).
- A skill id not in the graph, in the profile, the targets or the exclusions, throws `UnknownSkillError`; for a goal its message says whether the id was a target or an excluded skill (section 7), while the profile and the graph lookups say `Unknown skill id: 999`. A skill listed twice in the profile throws `InvalidProfileError`; listed twice in the targets or the exclusions, it throws `InvalidGoalError` (section 7). Zod rejects bad shapes and bounds, level 0 included, at the HTTP edge. Then, for the profile, `assertProfileSkillsKnownAndUnique` throws the domain errors, an unknown id before a repeated one: it names the first unknown id in profile order, and lists every repeated id once, ascending. Section 7 checks the targets and exclusions the same way.
- `targets` come from a template, from the LLM mapper, or by hand. Extra skills the user adds are just more targets; removed skills go in `excludedSkillIds`.
- `dailyMinutes` only feeds the optional pure function `forecastDays(totalHours, dailyMinutes) = ceil(totalHours * 60 / dailyMinutes)`. A missed day changes nothing (section 9).
- `goal.text` is trimmed and holds 1 to 500 characters: it will reach LLM prompts, so it is capped like any prompt input. `skills` may be empty: a skill with no row is level 0.
- A profile is stored in two tables: `skill_profiles` (goal and daily minutes) and `skill_profile_skills`, one row per skill the profile knows, so level 0 is never stored. CHECK constraints repeat every bound the domain enforces, so a row written around the domain still cannot hold an impossible value: the goal type is one of the three, the goal text is 1 to 500 characters, daily minutes are 15 to 480, `skill_id` is positive, the level is 1 to 4 and the years are not negative. `skill_id` has no foreign key because the skills live in data/skills.json, not in the database. Skills come back ascending by skill id.
- API: `POST /skill-profiles` stores a profile and answers 201 with it and its `id`. `GET /skill-profiles/:id` answers 200 or 404; the id is digits only with no leading zero, so each profile has one URL. There is no update route yet.

## 5. Effort and transfer discount

| Level step | 0 to 1 | 1 to 2 | 2 to 3 | 3 to 4 | 0 to 4 |
| ---------- | ------ | ------ | ------ | ------ | ------ |
| Hours      | 8      | 16     | 32     | 64     | 120    |

```text
discountPercent = parentDiscountPercent (25)  if the skill's parent has profile level >= transferMinimumLevel (2)
                  else siblingDiscountPercent (15) if any sibling has profile level >= transferMinimumLevel
                  else 0
hours(skill, from, to) = floor( (sum(stepHoursByLevel[level] for level in from+1..to) * (100 - discountPercent) + 50) / 100 )
```

- Sources are current profile levels only, never planned levels. A replan picks up new discounts.
- Best single source, no stacking. The discount applies to every step of the skill, including implied prerequisites.
- Integer arithmetic, half up, once per skill (not per step).
- Cross-branch transfer (Laravel to Python) is not in the graph, so it earns no discount. The LLM layer may say so in a note.

## 6. Goal templates

`data/goal-templates.json`: `{ id, name, type, keywords, targets: [{ skillId, level }] }`. They are the no-LLM goal mapping, and the fallback of the LLM goal mapper (docs/agent.md). The file is camelCase and strict like the overlay, and holds `{ version: 1, templates: [...] }`. Targets are in file order. Format: `Name id:level`.

| Template id            | Targets                                                                                                                                                                                 |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ai-engineer-rag`      | AI 1336:1, AI Engineering 1574:2, Prompt Engineering 559:3, RAG 1319:3, OpenAI API 558:2, Claude Code 1628:2, Python 75:3, LangChain 612:2, PostgreSQL 14:2, Docker 13:2, REST API 377:3 |
| `fullstack-typescript` | JavaScript 7:3, TypeScript 26:3, Node.js 33:3, React.js 9:3, Next.js 113:2, REST API 377:3, PostgreSQL 14:2, Git 233:2                                                                  |
| `backend-python`       | Python 75:3, FastAPI 430:3, REST API 377:3, PostgreSQL 14:3, Redis 19:2, Docker 13:2, Git 233:2                                                                                         |
| `devops-cloud`         | Linux 204:3, Bash 97:2, Git 233:2, Docker 13:3, Kubernetes 88:3, Terraform 152:2, AWS 17:3, GitHub Actions 1183:3, Grafana 134:2                                                        |
| `data-analyst`         | SQL 92:3, Python 75:3, Pandas 173:3, NumPy 167:2, Data Analytics 315:3, Tableau 454:2, Git 233:2                                                                                        |

Type and keywords of each template. The name is the label shown to the user. tests/data/goal-templates.test.ts pins the whole file, so a change here changes it with the file.

| Template id | Type | Keywords |
| --- | --- | --- |
| `ai-engineer-rag` | role | ai, rag, llm, genai, generative ai, openai, langchain, prompt |
| `backend-python` | role | python, backend, back end, fastapi, django, flask, api |
| `data-analyst` | role | data, analyst, analytics, sql, pandas, tableau, dashboards, bi |
| `devops-cloud` | role | devops, cloud, kubernetes, docker, terraform, aws, sre, infrastructure, ci/cd, platform |
| `fullstack-typescript` | stack | typescript, javascript, full stack, fullstack, react, next.js, node.js, node, frontend |

At start-up, after the graph, the service reads and validates the file, and it does not start if that fails. `InvalidGoalTemplatesError` lists every problem in one pass, with one limit: a wrong shape stops the other checks. The rules: `version` is 1 and the template list is not empty; each `id` is kebab-case and unique; `name` is not empty; `type` is a goal type (section 4); `keywords` and `targets` are not empty; no keyword is empty or repeated once normalized (below); every target skill is in skills.json, listed once per template, at a level 1 to 4; a key the file does not know fails start-up.

**Matching.** `mapGoalByTemplate(goal, templates)` is a pure function of the goal type and text:

1. Normalize the goal text and every keyword: lower case, each run of characters other than `a` to `z` and `0` to `9` becomes one space, then trim. So `Node.js` and `node js` read the same.
2. A keyword matches when its words occur side by side, as whole words, in the text: `rag` does not match "drag", and `generative ai` does not match "AI that is generative".
3. A template scores one point per matching keyword, however often it occurs.
4. The highest score wins. A tie goes to the template whose `type` equals the goal type, then to the lowest template id. Only a template that scores at least 1 can win.
5. When none scores, the answer is `{ templateId: null, targets: [] }` and the user enters the targets by hand.

API: `GET /skill-profiles/:id/goal-mapping` answers 200 with `{ templateId, targets, rationale, source }` for the stored goal. `source` is `fallback` when the matcher above answered, which is the case with no API key and whenever the agent fails or is paused; `rationale` is then null, and `fallbackReason` says why (`no_key`, `timeout`, `malformed`, `refusal`, `unknown_id`, `unavailable` or `circuit_open`, docs/agent.md section 4). It is `agent` when the LLM answered (docs/agent.md section 6): its `rationale` is one sentence, and its targets may differ from the template's. The targets are suggestions: it stores nothing, and the user may edit them before sending them to the gap analysis or the learning path. An unknown profile is a 404, a bad id is a 400.

## 7. Gap analysis

Input: profile, targets, exclusions, graph, overlay. Output: `GapAnalysis { steps: GapStep[], alreadyMet: SkillId[], warnings: PlanWarning[] }`, one step per skill. Steps:

1. Start from the targets, including extras, and remove every excluded skill. Each remaining skill gets a required level.
2. Close over prerequisites, from kept skills only. For a kept skill whose profile level is below its required level, take each unmet edge: raise the prerequisite's required level to at least `minimumLevel`. A prerequisite not yet in the set joins as `origin: 'prerequisite'`. If the prerequisite is excluded, it does not join: the user wins and the edge is ignored (not ordered, not counted as an unlock). A skill whose profile level already meets its required level is not expanded. Repeat until nothing changes.
3. Drop skills whose profile level meets the required level; list them in `alreadyMet`.
4. Cost every step with section 5.
5. Emit warnings from this final state only.

A gap step (`GapStep`, section 9) has `fromLevel` = the profile level and `toLevel` = the required level. Extras are `goal` steps. `requiredBy` lists, ascending by id, the kept gap skills with an unmet edge to this step's skill; it is empty for a plain goal step. Steps come ascending by skill id, and so does `alreadyMet`; the order of the path is section 8.

Before step 1 the targets and exclusions are checked like a profile: the first unknown id, targets before exclusions, throws `UnknownSkillError`, and its message says whether the id was a target or an excluded skill (`Unknown target skill id: 999`, `Unknown excluded skill id: 999`); then every id repeated within the targets or within the exclusions throws `InvalidGoalError`, all of them listed, targets first, each list ascending. A skill that is both a target and excluded is not an error: step 1 excludes it.

API: `POST /skill-profiles/:id/gap-analysis` takes `{ targets, excludedSkillIds }` and answers 200 with the `GapAnalysis` of the stored profile. It is computed per request and stores nothing. An unknown profile is a 404; a bad id or body is a 400.

| Warning                 | Severity | When                                                                                              |
| ----------------------- | -------- | ------------------------------------------------------------------------------------------------- |
| `prerequisite-added`    | info     | The final gap holds a skill the user did not target.                                              |
| `target-raised`         | info     | A target ended above the level the user chose, because a kept skill requires it.                  |
| `excluded-prerequisite` | warning  | A kept gap skill has an unmet edge to an excluded skill.                                          |
| `family-not-known`      | info     | A gap skill's direct parent has profile level 0 and is not in the gap. No step is added.          |
| `large-plan`            | warning  | Total hours are over 250 (`largePlanHours`).                                                      |
| `goal-already-met`      | info     | The gap is empty and `alreadyMet` is not.                                                         |

A `PlanWarning` is `{ code, severity, skillIds }`: `skillIds` is the one gap skill concerned (`excluded-prerequisite`: the kept skill, then the excluded one; `large-plan` and `goal-already-met`: empty). Warnings sort by code, then `skillIds`. Codes, severities, `origin` and `reason` values are kebab-case strings, closed Zod enums. Typed errors, thrown and mapped by the HTTP error handler: `UnknownSkillError` (400), `InvalidProfileError` (400, code `invalid-profile`, a skill listed twice in a profile), `InvalidGoalError` (400, code `invalid-goal`, a skill listed twice in the targets or the exclusions), `SkillProfileNotFoundError` (404), `PathVersionNotFoundError` (404, a version number the profile never stored, or no version yet), `PathStepNotFoundError` (404, section 9) and `PathVersionConflictError` (409, code `path-version-conflict`, a version number another request stored first, section 9) exist; `InvalidLevelError` does not yet, because the Zod schema rejects a level before any domain code sees it. A body or id that breaks its Zod schema is a 400 too, a request that matches no route is a 404 with code `not-found`, and anything else is a 500 with a generic body and the cause in the log. Every other 4xx that Fastify raises itself (malformed JSON, a body that is too large, an unsupported media type) keeps its own status under the one code `bad-request`, so a client branches on the status, not on a code per cause. Every error body is `{ code, message, issues? }`, with `code` a kebab-case value of a closed enum. Start-up errors, which stop the service before it serves a request and never reach the handler: `InvalidOverlayError`, `InvalidSkillGraphError`, `InvalidGoalTemplatesError`.

## 8. Ordering

Hard constraint: for each unmet overlay edge between two gap skills, the prerequisite step comes first. Kahn's algorithm builds the order. Among steps that are ready, take the first by this key:

1. A step whose direct category parent is also in the gap and not yet placed goes last. This is a preference only: if it is the only ready step it is taken, so it can never deadlock or add a step. An excluded parent is not in the gap.
2. More unlocks first. Unlocks are the transitive dependents in the gap, counted once over the unmet edges that exist after step 2 of section 7.
3. Fewer hours first.
4. Lower skill id first, so the result is stable.

The next step is position 1. It has no unmet prerequisite by construction. The tie-breaks know nothing about the goal's headline skill, so a big goal skill can land last (see example 1); the LLM layer may reorder within the hard constraints.

The edges are the unmet overlay edges between kept gap skills that section 7 lists as `requiredBy`. A step reached by two routes counts once as an unlock.

**Learning path.** A path is the gap in this order, numbered from 1, each step with a baseline brief (below) and the total of the hours. `planLearningPath` is a pure function: it is what the user sees when the LLM layer cannot personalize the plan.

```ts
interface LearningPath {
  readonly steps: readonly PathStep[];
  readonly totalHours: number;
  readonly warnings: readonly PlanWarning[]; // those of the gap analysis
}
```

API: `POST /skill-profiles/:id/learning-path` takes the body of the gap analysis, `{ targets, excludedSkillIds }`, and answers 200 with the `LearningPath` of the stored profile. It is a `PathVersion` (section 9) without the version number. It is computed per request and stores nothing: it is the preview, and `POST /skill-profiles/:id/path-versions` (section 9) is the route that stores a version. An unknown profile is a 404; a bad id or body is a 400.

**Baseline brief.** Each step carries a brief of three sentences, written from the step and the graph alone (`writeBaselineBrief`). Skills are named as in skills.json. A list of names reads `A`, `A and B` or `A, B and C`, in `requiredBy` order.

1. What to learn: `Learn {skill} to {toName}: {toDescription}.` when `fromLevel` is 0, otherwise `Take {skill} from {fromName} to {toName}: {toDescription}.` The names and descriptions are `LEVEL_NAMES` and `LEVEL_DESCRIPTIONS` (section 1).
2. Why it is there: with an empty `requiredBy`, `Your goal asks for it.` A goal step with `requiredBy`: `Your goal asks for it, and {names} build on it.` A prerequisite step: `{names} build on it.` The verb is `builds` for one name.
3. Effort: `About {hours} hours.`

Python in example 1 reads: `Learn Python to advanced: designs and reviews; debugs without help. Your goal asks for it, and AI Engineering builds on it. About 56 hours.`

## 9. Progress and replan

Only open steps appear in a path version.

```ts
interface StepTerms { readonly fromLevel: LevelOrNone; readonly toLevel: Level; readonly hours: number }
interface GapStep extends StepTerms {
  readonly skillId: SkillId;
  readonly origin: 'goal' | 'prerequisite';
  readonly requiredBy: readonly SkillId[];
}
interface PathStep extends GapStep {
  readonly position: number; // 1-based
  readonly brief: string; // section 8; the LLM layer may replace it
}
interface PathVersion {
  readonly version: number;
  readonly steps: readonly PathStep[];
  readonly totalHours: number;
  readonly warnings: readonly PlanWarning[];
}
interface PathDiff {
  readonly added: readonly PathStep[];
  readonly removed: readonly { readonly step: PathStep; readonly reason: 'excluded' | 'not-in-goal' }[];
  readonly completed: readonly PathStep[];
  readonly changed: readonly { readonly skillId: SkillId; readonly before: StepTerms; readonly after: StepTerms }[];
  readonly moved: readonly { readonly skillId: SkillId; readonly fromPosition: number; readonly toPosition: number }[];
  readonly remainingHoursBefore: number; // hours of the old version's open steps, as it stands at replan time
  readonly remainingHoursAfter: number; // totalHours of the new version
  readonly nextStepBefore: SkillId | null; // the old version's first open step, as it stands at replan time
  readonly nextStepAfter: SkillId | null; // the first step of the new version
}
type StepState = 'open' | 'done';
interface TrackedStep extends PathStep { readonly state: StepState }
interface PathProgress extends PathVersion {
  readonly steps: readonly TrackedStep[];
  readonly nextStep: SkillId | null; // the first open step
  readonly remainingHours: number; // the hours of the open steps
}
```

- **Step states.** A state is derived from the profile and never stored: a step is `done` when the profile level of its skill is at least the step's `toLevel`, otherwise `open`. The next step is the first open step, `null` when none is open; `remainingHours` adds up the open steps. `trackProgress` computes all three from a version and a profile.
- **Done.** Marking a step done sets the skill's profile level to `max(current, toLevel)` and keeps the years of experience; a skill the profile did not hold starts at 0 years. Marking it again changes nothing. A skill that is not a step of the version throws `PathStepNotFoundError`. It does not replan and stores no version: the stored hours stay as planned, and a discount that the finished skill gives its siblings shows at the next replan. Setting a lower level by hand also works and shrinks the step (`fromLevel` rises, hours drop).
- **Replan.** Posting the goal (targets and exclusions) again is what replans: gap and order are recomputed from the stored profile, from scratch, and compared with the latest version. A finished skill is known at its target level, so it does not come back, unless a later goal edit raises its target above that level; that creates a new, smaller step. Removed skills leave the new version; their history stays on the old one. New skills slot in by section 8.
- **No change, no version.** If steps (every field) and warnings are identical, no new version is stored, and the diff is empty. The path is an ordered queue, not a calendar, so a missed day changes nothing.
- A previous step missing from the new version is `completed` if its state is `done`, that is, the profile level reached its old `toLevel`; it is `completed` even if the goal now excludes it, because the work was done. Otherwise it is `removed`: reason `excluded` if its skill is in `excludedSkillIds`, else `not-in-goal` (target deleted, or an implied step nothing requires any more).
- `moved` lists skills in both versions whose rank among the shared steps differs. Added, removed and completed steps are left out of the rank. Positions are the 1-based positions in the full versions, for display only: a skill can move later in rank while its position number falls, as when steps ahead of it complete.
- **Before values.** `remainingHoursBefore` and `nextStepBefore` describe the old version as it stands when the replan runs: its open steps, with the hours it was planned with. They are not the version as first planned, so two steps done since then are already out of both.
- **List order.** `added`, `changed` and `moved` follow the new version; `removed` and `completed` follow the old one.
- **Storage.** A version is an immutable snapshot, written once and read whole, so it is stored as JSON in `path_versions` (steps and warnings), keyed by profile and version number, with no state. A read parses the JSON with the schema, and a row that does not match it is never served. One process reads the latest version, plans and stores in one synchronous handler, so only a second process can plan the same number; the key refuses the loser with `PathVersionConflictError`.

API, all on a stored profile: an unknown profile is a 404 and a bad id, number or body is a 400.

| Route                                                | Answer                                                                                                                                                                                  |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /skill-profiles/:id/path-versions`             | Body `{ targets, excludedSkillIds }`. Answers `{ path: PathProgress, diff: PathDiff \| null }`: 201 when it stores a version, 200 when nothing changed. `diff` is null for version 1. A number another request stored first is a 409 (`path-version-conflict`): posting again replans on top of it. |
| `GET /skill-profiles/:id/path-versions/:version`     | One stored `PathVersion` as it was planned. A number the profile never stored is a 404 (`path-version-not-found`).                                                                      |
| `GET /skill-profiles/:id/progress`                   | The latest version as a `PathProgress`. A profile with no version yet is a 404 (`path-version-not-found`).                                                                              |
| `POST /skill-profiles/:id/progress/steps/:skillId/done` | Marks the step done and answers the `PathProgress`. A skill that is not a step of the latest version is a 404 (`path-step-not-found`).                                               |

## 10. Worked examples

Persona (invented): 6 years of Laravel, goal "AI engineer building RAG apps", template `ai-engineer-rag`. Profile levels: PHP 4, Laravel 4, MySQL 3, REST API 3, Git 3, JavaScript 2, Redis 1, Docker 1, PostgreSQL 1. Everything else is 0. Hours use section 5; order uses section 8.

### Example 1: first path

REST API is already met (3 of 3). PostgreSQL costs 14 h, not 16: its parent SQL is level 0, but its sibling MySQL is level 3, so 16 × 0.85 = 13.6, rounded to 14. Laravel and PHP give no discount to anything here.

| #   | Skill (from to)             | Hours | Total | Why here                                              |
| --- | --------------------------- | ----- | ----- | ----------------------------------------------------- |
| 1   | AI (0 to 1)                 | 8     | 8     | Unlocks Prompt Engineering and RAG (2)                |
| 2   | OpenAI API (0 to 2)         | 24    | 32    | Unlocks LangChain and RAG (2)                         |
| 3   | Python (0 to 3)             | 56    | 88    | Unlocks AI Engineering (1); ties Prompt Eng, lower id |
| 4   | Prompt Engineering (0 to 3) | 56    | 144   | Unlocks RAG (1)                                       |
| 5   | PostgreSQL (1 to 2)         | 14    | 158   | Nothing unlocked; fewest hours                        |
| 6   | Docker (1 to 2)             | 16    | 174   | Next fewest                                           |
| 7-9 | LangChain, AI Engineering, Claude Code (each 0 to 2) | 72 | 246 | 24 h tie, by id: 612, 1574, 1628                 |
| 10  | RAG (0 to 3)                | 56    | 302   | Unlocks nothing; most hours, so last                  |

Warnings: `family-not-known` (PostgreSQL, parent SQL 92 at level 0), `large-plan` (302 over 250).

### Example 2: two steps done, replan

She marks AI and OpenAI API done: profile AI 1, OpenAI API 2. Version 1 is not touched. She then posts the same goal again, and the new gap has 8 steps and 266 h: version 2. Two things change besides the finished steps:

- AI Engineering drops from 24 h to 20 h. Its sibling OpenAI API is now level 2, so 24 × 0.85 = 20.4, rounded to 20.
- LangChain and AI Engineering swap. In example 1 they tied at 24 h and LangChain won on the lower id; at 20 h AI Engineering now comes first.

The diff, with steps shortened to skill ids:

```text
added: []   removed: []   completed: [1336, 558]
changed: [{ skillId: 1574, before: 0 to 2 at 24 h, after: 0 to 2 at 20 h }]
moved: [{ 1574: position 8 to 5 }, { 612: position 7 to 6 }]
remainingHoursBefore: 270   remainingHoursAfter: 266   nextStepBefore: 75   nextStepAfter: 75
```

`remainingHoursBefore` is 270, not 302: version 1 as it stands has two steps done (302 − 8 − 24), so the diff shows what the replan itself changes, 4 h. Python is the next step both before and after, since AI and OpenAI API were ahead of it. `moved` follows the new version, so AI Engineering (position 5) comes before LangChain (6).

New order: Python, Prompt Engineering, PostgreSQL, Docker, AI Engineering, LangChain, Claude Code, RAG. `large-plan` still fires (266).

### Example 3: edit the goal

Starting again from example 1, she removes Docker and Prompt Engineering and adds Redis at level 2 (profile 1, so 16 h, no parent, no discount). The new path is 246 h: Python (56), AI (8), OpenAI API (24), PostgreSQL (14), Redis (16), LangChain (24), AI Engineering (24), Claude Code (24), RAG (56).

- `excluded-prerequisite`: RAG requires Prompt Engineering at 2 and the profile has 0. The edge is ignored and RAG stays in the path. Removing Docker alone warns nothing: no kept skill requires it.
- `large-plan` clears (246 is not over 250). `family-not-known` for PostgreSQL stays.
- Python now goes first, then AI, then OpenAI API. With Prompt Engineering gone, AI unlocks nothing, and Python (unlocks AI Engineering) leads. OpenAI API unlocks LangChain and RAG, yet it still waits for AI: rule 1 of section 8 puts a step whose parent is unplaced behind every other ready step, so more unlocks cannot lift it ahead.
- Diff, from version 1 with nothing done: `added` Redis; `removed` Prompt Engineering, then Docker (the old version's order), both `excluded`; `completed` none; `changed` none; `moved` Python (3 to 1), AI (1 to 2), OpenAI API (2 to 3); hours 302 to 246; next step AI to Python.
