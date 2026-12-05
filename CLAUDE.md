@AGENTS.md

## Claude Code workflow

- At session start, read HANDOFF.md if it exists.
- Start multi-file work in plan mode and wait for my approval.
- One task per session. Before ending, update HANDOFF.md (gitignored): goal, done, open, next.
- Before each commit, run the idiom-reviewer subagent on the staged diff and fix what it finds.
- After any change under src/agent, run the failure-auditor subagent.
- Commit with: git commit -m "<subject>" --trailer "Decision: Dn" (one --trailer per decision). Nothing goes after the trailers.
- I run pnpm install, pnpm add and git push myself. Ask me when you need them.
