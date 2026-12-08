import {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
  Anthropic,
} from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import type { Message } from '@anthropic-ai/sdk/resources/messages';

import type { AgentSettings } from '../config.ts';
import type { AgentFault } from '../domain/agent-faults.ts';
import type { GoalTemplate } from '../domain/goal-templates-file.ts';
import type { SkillGraph } from '../domain/skill-graph.ts';
import { FAILURE_POLICY } from './failure-policy.ts';
import { goalMappingReplySchema, validateGoalMappingReply } from './goal-mapping-reply.ts';
import { type GoalMappingPrompt, buildGoalMappingPrompt } from './goal-mapping-prompt.ts';
import type { LlmCall, LlmFailure, LlmPort, LlmResult, LlmVerdict } from './llm-port.ts';
import { createSimulatedFaultFetch } from './simulated-fault-fetch.ts';

export interface AnthropicLlmOptions {
  readonly settings: AgentSettings;
  readonly templates: readonly GoalTemplate[];
  readonly skillGraph: SkillGraph;
  // Replaces the network in tests; production leaves it out.
  readonly fetch?: typeof globalThis.fetch;
}

// What a call that got no usable response knows about the model's side of it: nothing.
const NO_RESPONSE_FIGURES = { inputTokens: null, outputTokens: null, stopReason: null } as const;

// The SDK adds the request id to the message it returns; the type of `Message` does not have it.
type MessageWithRequestId = Message & { readonly _request_id?: string | null };

// What one attempt came to: a message, or a failure that the adapter knows.
type Delivery =
  | { readonly ok: true; readonly message: MessageWithRequestId }
  | { readonly ok: false; readonly failure: LlmFailure; readonly requestId: string | null };

type CountedDelivery = Delivery & { readonly attempts: number };

// A structural choice and not a setting: the adapter does all the retrying (`maxRetries` in the
// settings counts its attempts), so the SDK must do none.
const SDK_RETRIES_OFF = 0;

// The only file that imports the Anthropic SDK (docs/agent.md). It returns every expected failure
// as a value; an error it does not recognize is a bug and is thrown, so mapGoal logs it as
// `unexpected` instead of hiding it behind a guessed failure code.
export function createAnthropicLlm({
  settings,
  templates,
  skillGraph,
  fetch,
}: AnthropicLlmOptions): LlmPort {
  // The key is passed explicitly: left to itself the client also reads ANTHROPIC_API_KEY and the
  // profile of `ant auth login`, and an empty key must mean the agent is off, not "use whatever
  // credential this machine has". The SDK's retries are off: it would also retry a 408, a 409, a
  // 429 and a timeout, and it obeys a Retry-After of any length, so sendWithRetry retries instead,
  // by the policy table. The SDK logs the request, goal text included, to the console when
  // ANTHROPIC_LOG asks for it, so its logger is off: the log line of mapGoal is the only record of
  // a call.
  function createClient(clientFetch: typeof globalThis.fetch | undefined): Anthropic {
    return new Anthropic({
      apiKey: settings.apiKey,
      timeout: settings.timeoutMilliseconds,
      maxRetries: SDK_RETRIES_OFF,
      logLevel: 'off',
      fetch: clientFetch,
    });
  }
  const networkClient = createClient(fetch);
  // A simulated fault gets a client of its own, with the simulation as its fetch. Only the fetch
  // differs: the SDK, the retry policy and the judgment of the reply are the code a real failure
  // meets (docs/agent.md section 8). It is built per call because a fault is chosen per request.
  function clientFor(fault: AgentFault | undefined): Anthropic {
    if (fault === undefined) return networkClient;
    return createClient(createSimulatedFaultFetch(fault, skillGraph));
  }
  // Built once, so a schema that Zod cannot convert fails at start-up and not on the first request.
  const outputFormat = zodOutputFormat(goalMappingReplySchema);

  // One attempt, with a signal of its own. The SDK's timeout is cleared when the response headers
  // arrive, so a server could keep a GET waiting after them; the signal also ends the read of the
  // body.
  async function sendOnce(client: Anthropic, prompt: GoalMappingPrompt): Promise<Delivery> {
    const attemptTimeout = AbortSignal.timeout(settings.timeoutMilliseconds);
    try {
      // create, not parse: parse throws on a reply it cannot read before the stop reason can be
      // looked at, and a refusal or a cut-off reply must not look like a broken one.
      const message = await client.messages.create(
        {
          model: settings.model,
          max_tokens: settings.maxTokens,
          output_config: { effort: settings.effort, format: outputFormat },
          system: prompt.system,
          messages: [{ role: 'user', content: prompt.user }],
        },
        { signal: attemptTimeout },
      );
      return { ok: true, message };
    } catch (error) {
      return { ok: false, ...classifyOrRethrow(error, attemptTimeout.aborted) };
    }
  }

  // At most maxRetries more attempts, at once, and only after a failure that the policy table
  // marks as retryable.
  async function sendWithRetry(
    client: Anthropic,
    prompt: GoalMappingPrompt,
    attempt = 1,
  ): Promise<CountedDelivery> {
    const delivery = await sendOnce(client, prompt);
    const shouldRetry = !delivery.ok && FAILURE_POLICY[delivery.failure].isRetryable;
    if (shouldRetry && attempt <= settings.maxRetries) {
      return sendWithRetry(client, prompt, attempt + 1);
    }
    return { ...delivery, attempts: attempt };
  }

  return {
    async mapGoal(goalText: string, fault?: AgentFault): Promise<LlmResult> {
      const prompt = buildGoalMappingPrompt(goalText, templates, skillGraph);
      const startedAt = performance.now();
      const delivery = await sendWithRetry(clientFor(fault), prompt);
      const callFacts = {
        model: settings.model,
        attempts: delivery.attempts,
        latencyMilliseconds: Math.round(performance.now() - startedAt),
      };

      if (!delivery.ok) {
        const call: LlmCall = {
          ...callFacts,
          requestId: delivery.requestId,
          ...NO_RESPONSE_FIGURES,
        };
        return { ok: false, failure: delivery.failure, call };
      }
      const { message } = delivery;
      const call: LlmCall = {
        ...callFacts,
        requestId: message._request_id ?? null,
        inputTokens: message.usage.input_tokens,
        outputTokens: message.usage.output_tokens,
        stopReason: message.stop_reason,
      };
      return { ...judgeMessage(message, templates, skillGraph), call };
    },
  };
}

// The stop reason comes first: a reply that stopped for any reason but end_turn is not used, even
// when its text happens to be valid.
function judgeMessage(
  message: Message,
  templates: readonly GoalTemplate[],
  skillGraph: SkillGraph,
): LlmVerdict {
  if (message.stop_reason === 'refusal') return { ok: false, failure: 'refusal' };
  if (message.stop_reason === 'max_tokens') return { ok: false, failure: 'max-tokens' };
  if (message.stop_reason !== 'end_turn') return { ok: false, failure: 'invalid-reply' };

  // The model may put a thinking block before the answer; the answer is the first text block.
  const text = message.content.find((block) => block.type === 'text')?.text ?? '';
  let reply: unknown;
  try {
    reply = JSON.parse(text);
  } catch {
    return { ok: false, failure: 'invalid-reply' };
  }
  return validateGoalMappingReply(reply, templates, skillGraph);
}

// Returns the failure of an error the adapter knows, and throws any other.
function classifyOrRethrow(
  error: unknown,
  isAttemptTimedOut: boolean,
): {
  readonly failure: LlmFailure;
  readonly requestId: string | null;
} {
  // A timed-out attempt comes first: it surfaces as an abort of the SDK or as an abort of the
  // body, and neither is an error of the API, so the signal decides. The SDK also reads the text
  // of a connect error and calls it a timeout before the signal has fired, and that error is a kind
  // of connection error, so it is asked before the connection.
  if (isAttemptTimedOut || error instanceof APIConnectionTimeoutError) {
    return { failure: 'timeout', requestId: null };
  }
  if (error instanceof APIConnectionError) return { failure: 'connection', requestId: null };
  // The SDK parses the envelope of a 200 itself, and the message of its SyntaxError quotes the
  // text it could not read, which is the model's. The error is not passed on: a reply that cannot
  // be read is a malformed one.
  if (error instanceof SyntaxError) return { failure: 'invalid-reply', requestId: null };
  if (error instanceof APIError) {
    // instanceof narrows to APIError<any, ...>, so the status is read as unknown on purpose.
    const status: unknown = error.status;
    const failure = typeof status === 'number' ? failureOfStatus(status) : null;
    if (failure !== null) return { failure, requestId: error.requestID ?? null };
  }
  throw error;
}

function failureOfStatus(status: number): LlmFailure | null {
  if (status === 429) return 'rate-limited';
  if (status === 529) return 'overloaded';
  if (status === 401 || status === 403) return 'auth';
  if (status >= 500) return 'server-error';
  if (status >= 400) return 'bad-request';
  return null;
}
