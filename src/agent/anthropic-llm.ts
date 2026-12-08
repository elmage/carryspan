import {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
  Anthropic,
} from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import type { Message } from '@anthropic-ai/sdk/resources/messages';

import type { AgentSettings } from '../config.ts';
import type { GoalTemplate } from '../domain/goal-templates-file.ts';
import type { SkillGraph } from '../domain/skill-graph.ts';
import { goalMappingReplySchema, validateGoalMappingReply } from './goal-mapping-reply.ts';
import { type GoalMappingPrompt, buildGoalMappingPrompt } from './goal-mapping-prompt.ts';
import type { LlmCall, LlmFailure, LlmPort, LlmResult, LlmVerdict } from './llm-port.ts';

export interface AnthropicLlmOptions {
  readonly settings: AgentSettings;
  readonly templates: readonly GoalTemplate[];
  readonly skillGraph: SkillGraph;
  // Replaces the network in tests; production leaves it out.
  readonly fetch?: typeof globalThis.fetch;
}

// What a call that got no usable response knows about the model's side of it: nothing.
const NO_RESPONSE_FIGURES = { inputTokens: null, outputTokens: null, stopReason: null } as const;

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
  // credential this machine has". The timeout is per attempt and stops at the response headers; the
  // budget below bounds the whole call. The SDK logs the request, goal text included, to the
  // console when ANTHROPIC_LOG asks for it, so its logger is off: the log line of mapGoal is the
  // only record of a call.
  const client = new Anthropic({
    apiKey: settings.apiKey,
    timeout: settings.timeoutMilliseconds,
    maxRetries: settings.maxRetries,
    logLevel: 'off',
    fetch,
  });
  const callBudgetMilliseconds = settings.timeoutMilliseconds * (settings.maxRetries + 1);
  // Built once, so a schema that Zod cannot convert fails at start-up and not on the first request.
  const outputFormat = zodOutputFormat(goalMappingReplySchema);

  // The SDK obeys a Retry-After header however long it is, and its timeout is cleared when the
  // headers arrive, so a server could keep a GET waiting for minutes. The budget signal ends the
  // whole call, the sleep before a retry and the read of the body included.
  async function sendRequest(prompt: GoalMappingPrompt) {
    const callBudget = AbortSignal.timeout(callBudgetMilliseconds);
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
        { signal: callBudget },
      );
      return { ok: true as const, message };
    } catch (error) {
      return { ok: false as const, ...classifyOrRethrow(error, callBudget.aborted) };
    }
  }

  return {
    async mapGoal(goalText: string): Promise<LlmResult> {
      const prompt = buildGoalMappingPrompt(goalText, templates, skillGraph);
      const startedAt = performance.now();
      const delivery = await sendRequest(prompt);
      const callFacts = {
        model: settings.model,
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
  isBudgetSpent: boolean,
): {
  readonly failure: LlmFailure;
  readonly requestId: string | null;
} {
  // A spent budget comes first: it surfaces as an abort of the SDK or as an abort of the body, and
  // neither is an error of the API. The timeout of one attempt is a kind of connection error, so
  // it is asked before the connection.
  if (isBudgetSpent || error instanceof APIConnectionTimeoutError) {
    return { failure: 'timeout', requestId: null };
  }
  if (error instanceof APIConnectionError) return { failure: 'connection', requestId: null };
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
