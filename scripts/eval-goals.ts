import { runEvalGoals } from '../src/agent/evals/run-eval-goals.ts';

// Run it with `node --env-file-if-exists=.env scripts/eval-goals.ts`. It calls the real API, once
// for each of the goals, so it needs a key and costs a few cents. A person runs it, no test does
// (the test of this file runs it without a key; the rest is tested through runEvalGoals).
const { exitCode, stdout, stderr } = await runEvalGoals(process.env);
process.stdout.write(stdout);
process.stderr.write(stderr);
process.exitCode = exitCode;
