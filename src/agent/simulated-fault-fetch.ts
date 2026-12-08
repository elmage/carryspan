import type { AgentFault } from '../domain/agent-faults.ts';
import type { SkillGraph } from '../domain/skill-graph.ts';

const SIMULATED_MODEL = 'simulated-fault';
// The one level every simulated target asks for: the lowest, which the reply schema accepts.
const SIMULATED_LEVEL = 1;
const SIMULATED_RATIONALE = 'A simulated reply.';
// Text that no JSON parser accepts, so the reply is malformed whatever the parser.
const MALFORMED_TEXT = 'this is { not json';

type StopReason = 'end_turn' | 'refusal';

// A `fetch` for the Anthropic client that answers one chosen failure and never touches the
// network (docs/agent.md section 8). The SDK, the adapter and the validator then judge the answer
// with the code they use for a real one, so a fault exercises the real failure path and not a copy
// of it. The answers are shaped like the API's, down to the request id header, which names the
// fault so a log line of a simulated call cannot pass for a real one.
export function createSimulatedFaultFetch(
  fault: AgentFault,
  skillGraph: SkillGraph,
): typeof globalThis.fetch {
  return (_input, init) => respondWith(fault, skillGraph, init?.signal ?? null);
}

function respondWith(
  fault: AgentFault,
  skillGraph: SkillGraph,
  signal: AbortSignal | null,
): Promise<Response> {
  switch (fault) {
    case 'timeout':
      return hangUntilAborted(signal);
    case 'slow':
      return Promise.resolve(stalledBodyResponse(signal));
    case 'malformed':
      return Promise.resolve(messageResponse(fault, MALFORMED_TEXT, 'end_turn'));
    case 'refusal':
      return Promise.resolve(messageResponse(fault, '', 'refusal'));
    case 'unknown_skill':
      return Promise.resolve(
        messageResponse(fault, JSON.stringify(replyNamingUnknownSkill(skillGraph)), 'end_turn'),
      );
  }
}

// Unknown by construction: one more than the largest id the graph has, so no change to the data
// file can make it known.
function replyNamingUnknownSkill(skillGraph: SkillGraph) {
  const largestSkillId = Math.max(...skillGraph.skills.map(({ id }) => id));
  return {
    templateId: null,
    rationale: SIMULATED_RATIONALE,
    targets: [{ skillId: largestSkillId + 1, level: SIMULATED_LEVEL }],
  };
}

// No tokens were used: nothing was sent to a model.
function messageResponse(fault: AgentFault, text: string, stopReason: StopReason): Response {
  return new Response(
    JSON.stringify({
      id: 'msg_simulated',
      type: 'message',
      role: 'assistant',
      model: SIMULATED_MODEL,
      content: [{ type: 'text', text }],
      stop_reason: stopReason,
      stop_sequence: null,
      usage: { input_tokens: 0, output_tokens: 0 },
    }),
    {
      status: 200,
      headers: { 'content-type': 'application/json', 'request-id': `req_simulated_${fault}` },
    },
  );
}

// Sends the headers and then never the body: the SDK's own timeout ends with the headers, so only
// the abort of the attempt ends this one.
function stalledBodyResponse(signal: AbortSignal | null): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      onAbort(signal, () => {
        controller.error(abortError());
      });
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'application/json' } });
}

// A server that accepts the connection and never answers.
function hangUntilAborted(signal: AbortSignal | null): Promise<Response> {
  return new Promise((_resolve, reject) => {
    onAbort(signal, () => {
      reject(abortError());
    });
  });
}

// Runs the callback when the signal aborts, or at once when it already has.
function onAbort(signal: AbortSignal | null, callback: () => void): void {
  if (signal === null) return;
  if (signal.aborted) {
    callback();
    return;
  }
  signal.addEventListener('abort', callback, { once: true });
}

function abortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError');
}
