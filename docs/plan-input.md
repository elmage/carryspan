# Plan input for docs/domain.md

Source: the Go Beyond Your Stack build plan. Use these two sections to write docs/domain.md.

## The skill graph
skills.json is a shallow taxonomy, not a prerequisite graph: 100 skills, 40 roots, at most 2 levels deep, and each node is only {id, name, parent_id}. I checked it: IDs are unique, every parent exists, no names repeat, no cycles. It has no levels, no effort, no goals and no cross-branch prerequisites, so everything a real path needs beyond "parent before child" is yours to add. That gap is exactly where the LLM earns its place.
What it gives you is a usable baseline order: PHP before Laravel, Python before FastAPI, JavaScript before Node.js before Next.js, SQL before PostgreSQL, QA before Automation Testing before Playwright. A known parent also makes a good transfer signal: someone who knows Python learns FastAPI faster than someone who does not.
- Quirk in the data
 | Example
 | How to handle it
 |
- Parent is a category, not a prerequisite
 | Kotlin under Android; Jest and Cypress under JavaScript; Kubernetes and Grafana under DevOps
 | Treat parent edges as "related, usually earlier", not hard blockers, for category parents
 |
- Real prerequisites missing
 | Next.js sits under Node.js but needs React.js; Kubernetes needs Docker; React Native needs React.js
 | A small hand-written prerequisites.json overlay of cross-branch edges, logged as a decision
 |
- No levels
 | Only names
 | A level enum in code: none, beginner, intermediate, advanced, expert
 |
- No effort
 | Nothing to estimate time from
 | A documented effort constant per level step with a transfer discount; the LLM refines it per user
 |
- No goals
 | No "Backend engineer" or "AI engineer" node
 | 4 to 6 goal templates that map to real skill IDs, used as the no-LLM fallback
 | Six skills make a strong demo goal because they are in the graph: AI, AI Engineering, Prompt Engineering, RAG, OpenAI API and Claude Code. A persona like "6 years of Laravel, wants to become an AI engineer in Python" exercises transfer, parents, cross-branch edges and the LLM mapper in one run. Use an invented persona, not yourself: the work log template asks for no personal details.
Load the graph through one module that validates it at startup (unique IDs, parents exist, no cycles) and test that module. The README calls this a simplified version of Proxify's taxonomy, so code that assumes nothing about its size or depth reads as deliberate design.

## The five capabilities
Each capability is a deterministic function first and an LLM enhancement second, so all five still run with the API key removed. The demo column is what the camera must see.
- Capability
 | Deterministic core
 | LLM layer
 | Demo moment
 |
- Skill profile
 | Store skills with levels 1 to 4, years of experience, goal type and text, daily minutes. Reject skill IDs not in the graph
 | Free-text goal becomes suggested target skills, each with a one-line reason. The user accepts or edits
 | Create a persona: 6 years of Laravel, goal "AI engineer building RAG apps"
 |
- Gap analysis
 | Targets plus their prerequisites, minus skills already known at the required level, then user overrides. Warn when a removed skill is a prerequisite of a kept one
 | One line per gap skill on why it is there
 | Remove Docker, add Redis, watch the gap and warnings update
 |
- Learning path
 | Topological order with prerequisites first. Ties go to skills that unlock more targets, then lower effort. Effort is hours per level step with a discount when the parent or a sibling is known
 | Reorders within the hard constraints, adjusts estimates, writes a brief, a checkpoint and a transfer note per step
 | The same profile with the agent off, then on, side by side
 |
- Progress check
 | Next step is the first open step whose prerequisites are done or known. A replan keeps progress by skill ID and returns a diff
 | Optional extension: two check questions before a step counts as done
 | Mark two steps done, change the goal, show the diff banner
 |
- Agent feature
 | None: this row is the LLM
 | Goal mapping plus plan personalization, both behind a validator and a fallback
 | Inject an overloaded error on camera: a labeled baseline path appears and nothing breaks
 | What happens when the path changes, which the README asks you to show:
Done steps stay done. A finished step marks that skill as known at its target level, so it never comes back.
Removed skills drop out of the new version. Their history stays on the old version.
New skills slot in by dependency order, and the next step is recomputed.
The response carries the diff: steps added, removed and moved, plus remaining hours before and after.
A missed day changes nothing. The path is an ordered queue, not a calendar, so it never builds up overdue debt. A finish-date forecast from remaining hours and daily minutes is a cheap extension.