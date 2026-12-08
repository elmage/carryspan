import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { createSimulatedFaultFetch } from '../../src/agent/simulated-fault-fetch.ts';
import { AGENT_FAULTS, type AgentFault } from '../../src/domain/agent-faults.ts';
import { loadSkillGraph } from '../../src/load-skill-graph.ts';

const skillGraph = loadSkillGraph();
const API_URL = 'https://api.example.test/v1/messages';

// The fetch the adapter hands to the SDK client, asked once, with the signal of an attempt.
function simulate(fault: AgentFault, signal: AbortSignal): Promise<Response> {
  return createSimulatedFaultFetch(fault, skillGraph)(API_URL, { signal });
}

// Lets every promise that can settle without a timer do so (a timer of 0 runs after all of them),
// so a call that is still pending afterwards is waiting for something else. A wrong implementation
// settles at once and is caught.
function waitOneMacrotask(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

const messageSchema = z.object({ content: z.array(z.object({ text: z.string() })) });
const replySchema = z.object({ targets: z.array(z.object({ skillId: z.number() })) });

describe('createSimulatedFaultFetch', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(AGENT_FAULTS)('%s never reaches the network', async (fault) => {
    const network = vi.spyOn(globalThis, 'fetch');
    const controller = new AbortController();

    const outcome = simulate(fault, controller.signal);
    controller.abort();
    await Promise.allSettled([outcome]);

    expect(network).not.toHaveBeenCalled();
  });

  describe('timeout', () => {
    it('gives no response until the signal aborts, and then fails as an abort', async () => {
      const controller = new AbortController();
      let isSettled = false;
      const outcome = simulate('timeout', controller.signal).finally(() => {
        isSettled = true;
      });

      await waitOneMacrotask();
      const wasSettledBeforeAbort = isSettled;
      controller.abort();

      expect(wasSettledBeforeAbort).toBe(false);
      await expect(outcome).rejects.toMatchObject({ name: 'AbortError' });
    });
  });

  describe('slow', () => {
    it('sends its headers at once and stalls the body until the signal aborts', async () => {
      const controller = new AbortController();

      const response = await simulate('slow', controller.signal);
      let isBodySettled = false;
      const body = response.text().finally(() => {
        isBodySettled = true;
      });
      await waitOneMacrotask();
      const wasBodySettledBeforeAbort = isBodySettled;
      controller.abort();

      expect(response.status).toBe(200);
      expect(wasBodySettledBeforeAbort).toBe(false);
      await expect(body).rejects.toMatchObject({ name: 'AbortError' });
    });
  });

  describe('unknown_skill', () => {
    // Unknown to the graph, whatever the data file holds: that is what the validator must reject.
    it('names a skill id that the graph does not have', async () => {
      const response = await simulate('unknown_skill', new AbortController().signal);

      const message = messageSchema.parse(await response.json());
      const reply = replySchema.parse(JSON.parse(message.content[0]?.text ?? ''));
      expect(reply.targets.map(({ skillId }) => skillGraph.hasSkill(skillId))).toEqual([false]);
    });
  });

  describe('a signal that has already aborted', () => {
    it('makes timeout fail as an abort at once', async () => {
      const outcome = simulate('timeout', AbortSignal.abort());

      await expect(outcome).rejects.toMatchObject({ name: 'AbortError' });
    });

    it('makes the body of slow fail as an abort at once', async () => {
      const response = await simulate('slow', AbortSignal.abort());

      await expect(response.text()).rejects.toMatchObject({ name: 'AbortError' });
    });
  });

  describe('a request without a signal', () => {
    it('is answered when the fault needs none', async () => {
      const response = await createSimulatedFaultFetch('refusal', skillGraph)(API_URL);

      expect(response.status).toBe(200);
    });

    // Nothing can end a call that waits for an abort when there is no signal: it stays pending, as
    // a server that never answers would, and does not throw.
    it('leaves timeout pending, because nothing can abort it', async () => {
      let isSettled = false;
      const outcome = createSimulatedFaultFetch(
        'timeout',
        skillGraph,
      )(API_URL).finally(() => {
        isSettled = true;
      });
      outcome.catch(() => undefined);

      await waitOneMacrotask();

      expect(isSettled).toBe(false);
    });
  });
});
