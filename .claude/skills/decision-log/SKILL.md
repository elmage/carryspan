---
name: decision-log
description: Add the next decision entry to .worklog/README.md in the kit's format.
disable-model-invocation: true
---

1. Read .worklog/README.md and find the highest existing Dn. The new entry is D(n+1).
2. Ask me for anything you cannot state from this session: the options I weighed, why I chose, and where I steered or overruled you.
3. Write the entry with every template field: When (challenge day; kick-off day is day 1), Area, Context, Options considered (at least two), Choice, Why, Agent's role, Commits (leave empty), Looking back (leave empty).
4. A few lines per field. Keep the whole file under 200 lines. No names or personal details.
5. Remind me that every commit carrying this decision out needs --trailer "Decision: D(n+1)", and that the entry must land in the same commit as the first code that carries it out, or earlier.
