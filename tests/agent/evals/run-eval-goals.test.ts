import { describe, expect, it } from 'vitest';

import { GOAL_COMPARISON_CASES } from '../../../src/agent/evals/goal-comparison-cases.ts';
import { runEvalGoals } from '../../../src/agent/evals/run-eval-goals.ts';
import { createFaultFetch } from '../../support/fault-fetch.ts';

// Not a real key: every call below goes to a fault fetch and never to the network.
const TEST_KEY = 'sk-test-not-a-real-key';
const GOAL_COUNT = GOAL_COMPARISON_CASES.length;

describe('runEvalGoals', () => {
  it('exits 1 with the reason on stderr and nothing on stdout when there is no key', async () => {
    const result = await runEvalGoals({});

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toMatch(/^ANTHROPIC_API_KEY is not set: .+\n$/);
    expect(result.stdout).toBe('');
  });

  it('prints the full response, the table and the summary when the model answers every goal', async () => {
    const reply = JSON.stringify({
      templateId: 'devops-cloud',
      rationale: 'The goal names devops tools.',
      targets: [],
    });
    const faultFetch = createFaultFetch({ kind: 'message', text: reply });

    const result = await runEvalGoals({ ANTHROPIC_API_KEY: TEST_KEY }, faultFetch.fetch);

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout).toContain('"source": "agent"');
    expect(result.stdout).toContain(
      `Agent answered itself: ${String(GOAL_COUNT)} of ${String(GOAL_COUNT)}`,
    );
    expect(result.stdout.endsWith('\n')).toBe(true);
  });

  it('still exits 0 and says the agent answered none when the key is refused', async () => {
    const faultFetch = createFaultFetch({ kind: 'http-error', status: 401 });

    const result = await runEvalGoals({ ANTHROPIC_API_KEY: TEST_KEY }, faultFetch.fetch);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('The agent answered none of the goals');
    expect(result.stdout).toContain('unavailable (auth)');
    expect(result.stdout).toContain(`Agent answered itself: 0 of ${String(GOAL_COUNT)}`);
  });

  it('names an overloaded API in the table instead of hiding it behind "unavailable"', async () => {
    const faultFetch = createFaultFetch({ kind: 'http-error', status: 529 });

    const result = await runEvalGoals({ ANTHROPIC_API_KEY: TEST_KEY }, faultFetch.fetch);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('unavailable (overloaded)');
  });

  it('exits 1 with the configuration issue instead of crashing when .env holds a bad setting', async () => {
    const faultFetch = createFaultFetch({ kind: 'http-error', status: 401 });

    const result = await runEvalGoals(
      { ANTHROPIC_API_KEY: TEST_KEY, PORT: 'not-a-port' },
      faultFetch.fetch,
    );

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toMatch(/^Invalid configuration: PORT: .+\n$/);
    expect(result.stdout).toBe('');
    expect(faultFetch.requests).toHaveLength(0);
  });

  it('never writes the key to stdout or stderr', async () => {
    const faultFetch = createFaultFetch({ kind: 'http-error', status: 401 });

    const result = await runEvalGoals({ ANTHROPIC_API_KEY: TEST_KEY }, faultFetch.fetch);

    expect(result.stdout).not.toContain(TEST_KEY);
    expect(result.stderr).not.toContain(TEST_KEY);
  });
});
