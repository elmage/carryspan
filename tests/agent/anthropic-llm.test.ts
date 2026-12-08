import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { createAnthropicLlm } from '../../src/agent/anthropic-llm.ts';
import { buildGoalMappingPrompt } from '../../src/agent/goal-mapping-prompt.ts';
import type { LlmCall, LlmFailure, LlmGoalMapping } from '../../src/agent/llm-port.ts';
import { mapGoal } from '../../src/agent/map-goal.ts';
import type { AgentSettings } from '../../src/config.ts';
import { mapGoalByTemplate } from '../../src/domain/template-goal-mapping.ts';
import { loadGoalTemplates } from '../../src/load-goal-templates.ts';
import { loadSkillGraph } from '../../src/load-skill-graph.ts';
import { AGENT_SETTINGS, FULLSTACK_TYPESCRIPT_MAPPING } from '../support/agent-fixtures.ts';
import {
  FAULT_INPUT_TOKENS,
  FAULT_OUTPUT_TOKENS,
  type Fault,
  type FaultFetch,
  createFaultFetch,
} from '../support/fault-fetch.ts';
import { createRecordingLog } from '../support/recording-log.ts';

const skillGraph = loadSkillGraph();
const templates = loadGoalTemplates(skillGraph);

// The keywords pick backend-python for this goal, and FULLSTACK_TYPESCRIPT_MAPPING picks another
// template, so an answer tells by its template whether the agent or the keywords produced it.
const GOAL = { type: 'role', text: 'Backend developer in Python' } as const;
const KEYWORD_ANSWER = {
  ...mapGoalByTemplate(GOAL, templates),
  rationale: null,
  source: 'keywords',
};

const REQUEST_ID = 'req_fault_reply';

function replyFault(reply: unknown, stopReason?: string): Fault {
  const text = typeof reply === 'string' ? reply : JSON.stringify(reply);
  return stopReason === undefined
    ? { kind: 'message', text, requestId: REQUEST_ID }
    : { kind: 'message', text, requestId: REQUEST_ID, stopReason };
}

function createLlm(faults: Fault | readonly Fault[], settings: Partial<AgentSettings> = {}) {
  const faultFetch = createFaultFetch(faults);
  const llm = createAnthropicLlm({
    settings: { ...AGENT_SETTINGS, ...settings },
    templates,
    skillGraph,
    fetch: faultFetch.fetch,
  });
  return { llm, faultFetch };
}

async function mapThroughAdapter(
  faults: Fault | readonly Fault[],
  settings: Partial<AgentSettings> = {},
) {
  const { llm, faultFetch } = createLlm(faults, settings);
  const log = createRecordingLog();
  const answer = await mapGoal(GOAL, { llm, templates }, log);
  return { answer, log, faultFetch };
}

// What a log line knows about a call besides the model and the latency, which every line has.
type CallFacts = Omit<LlmCall, 'model' | 'latencyMilliseconds'>;

// What a call that got a complete reply knows, for the tests that end in a failure of the reply.
const REPLY_FACTS: CallFacts = {
  requestId: REQUEST_ID,
  inputTokens: FAULT_INPUT_TOKENS,
  outputTokens: FAULT_OUTPUT_TOKENS,
  stopReason: 'end_turn',
};

// What a call that got no usable response knows: no tokens, no stop reason.
const NO_RESPONSE: CallFacts = {
  requestId: null,
  inputTokens: null,
  outputTokens: null,
  stopReason: null,
};

// Every failure ends the same way (docs/agent.md section 4): the keyword answer, and one warning
// that names the failure and carries what the call knew.
function expectKeywordFallback(
  outcome: Awaited<ReturnType<typeof mapThroughAdapter>>,
  failure: LlmFailure,
  facts: CallFacts,
): void {
  expect(outcome.answer).toEqual(KEYWORD_ANSWER);
  expect(outcome.log.lines).toEqual([
    {
      level: 'warn',
      message: expect.any(String) as unknown,
      fields: {
        ...facts,
        model: AGENT_SETTINGS.model,
        latencyMilliseconds: expect.any(Number) as unknown,
        outcome: failure,
      },
    },
  ]);
}

function sentBody(faultFetch: FaultFetch): Record<string, unknown> {
  const [request] = faultFetch.requests;
  return z.record(z.string(), z.unknown()).parse(request?.body);
}

// Which header carries the key is the SDK's choice (a bearer token as of 1.18), so the tests
// look for credential headers by name and do not pin the scheme.
const CREDENTIAL_HEADERS = ['authorization', 'x-api-key'];

function credentialsSentBy(faultFetch: FaultFetch): string[] {
  const [request] = faultFetch.requests;
  return Object.entries(request?.headers ?? {})
    .filter(([name]) => CREDENTIAL_HEADERS.includes(name))
    .map(([, value]) => value);
}

describe('createAnthropicLlm', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  describe('a valid reply', () => {
    it('is returned as the mapping, with the facts of the call', async () => {
      const { llm } = createLlm(replyFault(FULLSTACK_TYPESCRIPT_MAPPING));

      const result = await llm.mapGoal(GOAL.text);

      const { latencyMilliseconds, ...call } = result.call;
      expect(result.ok).toBe(true);
      expect(result.ok && result.mapping).toEqual(FULLSTACK_TYPESCRIPT_MAPPING);
      expect(call).toEqual({
        requestId: REQUEST_ID,
        model: AGENT_SETTINGS.model,
        inputTokens: FAULT_INPUT_TOKENS,
        outputTokens: FAULT_OUTPUT_TOKENS,
        stopReason: 'end_turn',
      });
      expect(Number.isInteger(latencyMilliseconds) && latencyMilliseconds >= 0).toBe(true);
    });

    it('may say that no template fits', async () => {
      const noFit: LlmGoalMapping = { templateId: null, rationale: 'Nothing fits.', targets: [] };
      const { llm } = createLlm(replyFault(noFit));

      const result = await llm.mapGoal(GOAL.text);

      expect(result.ok && result.mapping).toEqual(noFit);
    });

    it('answers from the agent through mapGoal, with one info line', async () => {
      const { answer, log } = await mapThroughAdapter(replyFault(FULLSTACK_TYPESCRIPT_MAPPING));

      expect(answer).toEqual({
        templateId: FULLSTACK_TYPESCRIPT_MAPPING.templateId,
        targets: FULLSTACK_TYPESCRIPT_MAPPING.targets,
        rationale: FULLSTACK_TYPESCRIPT_MAPPING.rationale,
        source: 'agent',
      });
      expect(log.lines).toEqual([
        {
          level: 'info',
          message: expect.any(String) as unknown,
          fields: {
            requestId: REQUEST_ID,
            model: AGENT_SETTINGS.model,
            latencyMilliseconds: expect.any(Number) as unknown,
            inputTokens: FAULT_INPUT_TOKENS,
            outputTokens: FAULT_OUTPUT_TOKENS,
            stopReason: 'end_turn',
            outcome: 'success',
          },
        },
      ]);
    });
  });

  describe('the request', () => {
    it('holds the model, the token cap, the prompt, the goal and the output config, and nothing else', async () => {
      const { llm, faultFetch } = createLlm(replyFault(FULLSTACK_TYPESCRIPT_MAPPING));
      const prompt = buildGoalMappingPrompt(GOAL.text, templates, skillGraph);

      await llm.mapGoal(GOAL.text);

      expect(faultFetch.requests).toHaveLength(1);
      const body = sentBody(faultFetch);
      // No temperature, top_p, top_k, tool_choice, tools or thinking: Sonnet 5.5 and Opus 5.5 answer
      // 400 to some of them, and nothing here needs them.
      expect(Object.keys(body).toSorted()).toEqual([
        'max_tokens',
        'messages',
        'model',
        'output_config',
        'system',
      ]);
      expect(body).toMatchObject({
        model: AGENT_SETTINGS.model,
        max_tokens: AGENT_SETTINGS.maxTokens,
        system: prompt.system,
        messages: [{ role: 'user', content: prompt.user }],
      });
    });

    it('asks for low effort and a JSON schema of the reply', async () => {
      const { llm, faultFetch } = createLlm(replyFault(FULLSTACK_TYPESCRIPT_MAPPING));

      await llm.mapGoal(GOAL.text);

      expect(sentBody(faultFetch).output_config).toMatchObject({
        effort: AGENT_SETTINGS.effort,
        format: {
          type: 'json_schema',
          schema: { type: 'object', properties: { templateId: {}, rationale: {}, targets: {} } },
        },
      });
    });

    it('puts the goal text only in the user message', async () => {
      const { llm, faultFetch } = createLlm(replyFault(FULLSTACK_TYPESCRIPT_MAPPING));

      await llm.mapGoal(GOAL.text);

      const { system, messages } = sentBody(faultFetch);
      expect(String(system)).not.toContain(GOAL.text);
      expect(JSON.stringify(messages)).toContain(GOAL.text);
    });

    // The SDK logs the request, goal text included, at debug level, to the console and outside the
    // log of the app, and the level comes from the environment. The adapter pins it.
    it('keeps the SDK from logging anything, whatever ANTHROPIC_LOG says', async () => {
      vi.stubEnv('ANTHROPIC_LOG', 'debug');
      const consoleSpies = (['debug', 'info', 'log', 'warn', 'error'] as const).map((method) =>
        vi.spyOn(console, method).mockImplementation(() => undefined),
      );

      await mapThroughAdapter(replyFault(FULLSTACK_TYPESCRIPT_MAPPING));
      await mapThroughAdapter({ kind: 'http-error', status: 500 });

      expect(consoleSpies.flatMap((spy) => spy.mock.calls)).toEqual([]);
    });

    it('sends the key it was given, and no other credential', async () => {
      const { llm, faultFetch } = createLlm(replyFault(FULLSTACK_TYPESCRIPT_MAPPING));

      await llm.mapGoal(GOAL.text);

      const credentials = credentialsSentBy(faultFetch);
      expect(credentials).toHaveLength(1);
      expect(credentials[0]).toContain(AGENT_SETTINGS.apiKey);
      expect(faultFetch.requests[0]?.url).toMatch(/\/v1\/messages$/);
    });

    it('ignores a credential in the environment, so an empty key cannot fall back to one', async () => {
      vi.stubEnv('ANTHROPIC_API_KEY', 'key-from-the-environment');
      vi.stubEnv('ANTHROPIC_AUTH_TOKEN', 'token-from-the-environment');
      const { llm, faultFetch } = createLlm(replyFault(FULLSTACK_TYPESCRIPT_MAPPING));

      await llm.mapGoal(GOAL.text);

      const credentials = credentialsSentBy(faultFetch);
      expect(credentials).toHaveLength(1);
      expect(credentials[0]).toContain(AGENT_SETTINGS.apiKey);
      expect(JSON.stringify(faultFetch.requests)).not.toContain('from-the-environment');
    });
  });

  describe('a reply that is not usable', () => {
    it('is invalid-reply when the text is not JSON', async () => {
      const outcome = await mapThroughAdapter(replyFault('this is { not json'));

      expectKeywordFallback(outcome, 'invalid-reply', REPLY_FACTS);
    });

    it('is invalid-reply when it holds a key the model was not asked for', async () => {
      const outcome = await mapThroughAdapter(
        replyFault({ ...FULLSTACK_TYPESCRIPT_MAPPING, reasoning: 'hmm' }),
      );

      expectKeywordFallback(outcome, 'invalid-reply', REPLY_FACTS);
    });

    it('is unknown-template when the template id is not in data/goal-templates.json', async () => {
      const outcome = await mapThroughAdapter(
        replyFault({ ...FULLSTACK_TYPESCRIPT_MAPPING, templateId: 'laravel-wizard' }),
      );

      expectKeywordFallback(outcome, 'unknown-template', REPLY_FACTS);
    });

    it('is invalid-reply when the same skill id is named twice', async () => {
      const outcome = await mapThroughAdapter(
        replyFault({
          ...FULLSTACK_TYPESCRIPT_MAPPING,
          targets: [
            { skillId: 26, level: 3 },
            { skillId: 26, level: 2 },
          ],
        }),
      );

      expectKeywordFallback(outcome, 'invalid-reply', REPLY_FACTS);
    });

    it('is unknown-skill when a target skill id is not in data/skills.json', async () => {
      const outcome = await mapThroughAdapter(
        replyFault({ ...FULLSTACK_TYPESCRIPT_MAPPING, targets: [{ skillId: 999_999, level: 3 }] }),
      );

      expectKeywordFallback(outcome, 'unknown-skill', REPLY_FACTS);
    });
  });

  describe('a reply that stopped early', () => {
    it('is refusal, and its content is not used even when it is a valid reply', async () => {
      const outcome = await mapThroughAdapter(replyFault(FULLSTACK_TYPESCRIPT_MAPPING, 'refusal'));

      expectKeywordFallback(outcome, 'refusal', { ...REPLY_FACTS, stopReason: 'refusal' });
    });

    it('is max-tokens, and its content is not used even when it is a valid reply', async () => {
      const outcome = await mapThroughAdapter(
        replyFault(FULLSTACK_TYPESCRIPT_MAPPING, 'max_tokens'),
      );

      expectKeywordFallback(outcome, 'max-tokens', { ...REPLY_FACTS, stopReason: 'max_tokens' });
    });

    it.each(['pause_turn', 'tool_use', 'stop_sequence', 'model_context_window_exceeded'])(
      'is invalid-reply for any other stop reason (%s), and its content is not used',
      async (stopReason) => {
        const outcome = await mapThroughAdapter(
          replyFault(FULLSTACK_TYPESCRIPT_MAPPING, stopReason),
        );

        expectKeywordFallback(outcome, 'invalid-reply', {
          requestId: REQUEST_ID,
          inputTokens: FAULT_INPUT_TOKENS,
          outputTokens: FAULT_OUTPUT_TOKENS,
          stopReason,
        });
      },
    );
  });

  describe('an HTTP error', () => {
    const HTTP_REQUEST_ID = 'req_fault_http';
    const rows: readonly { readonly status: number; readonly failure: LlmFailure }[] = [
      { status: 429, failure: 'rate-limited' },
      { status: 529, failure: 'overloaded' },
      { status: 500, failure: 'server-error' },
      { status: 503, failure: 'server-error' },
      { status: 401, failure: 'auth' },
      { status: 403, failure: 'auth' },
      { status: 400, failure: 'bad-request' },
      { status: 404, failure: 'bad-request' },
      { status: 422, failure: 'bad-request' },
    ];

    it.each(rows)('$status is $failure', async ({ status, failure }) => {
      const outcome = await mapThroughAdapter({
        kind: 'http-error',
        status,
        requestId: HTTP_REQUEST_ID,
      });

      expectKeywordFallback(outcome, failure, { ...NO_RESPONSE, requestId: HTTP_REQUEST_ID });
    });

    it('is retried once when the server fails, as the settings say', async () => {
      const { faultFetch } = await mapThroughAdapter({ kind: 'http-error', status: 500 });

      expect(faultFetch.requests).toHaveLength(2);
    });

    it('is not retried when the request itself was refused', async () => {
      const { faultFetch } = await mapThroughAdapter({ kind: 'http-error', status: 400 });

      expect(faultFetch.requests).toHaveLength(1);
    });
  });

  describe('no answer', () => {
    // The SDK waits half a second or more before it retries a dropped connection or a timeout, so
    // these two tests turn the retry off: what they pin is the failure, not the retry.
    it('is timeout when the server does not answer within the timeout of the settings', async () => {
      const outcome = await mapThroughAdapter(
        { kind: 'hang' },
        { timeoutMilliseconds: 20, maxRetries: 0 },
      );

      expectKeywordFallback(outcome, 'timeout', NO_RESPONSE);
    });

    it('is connection when the connection drops', async () => {
      const outcome = await mapThroughAdapter({ kind: 'network-error' }, { maxRetries: 0 });

      expectKeywordFallback(outcome, 'connection', NO_RESPONSE);
    });

    // The SDK obeys a Retry-After header with no upper bound and its timeout ends with the
    // headers, so the call has a budget of its own: the timeout of each attempt, times the attempts.
    it('is timeout when the server asks for a wait longer than the whole call may take', async () => {
      const outcome = await mapThroughAdapter(
        { kind: 'http-error', status: 429, retryAfterMilliseconds: 60_000 },
        { timeoutMilliseconds: 20, maxRetries: 1 },
      );

      expectKeywordFallback(outcome, 'timeout', NO_RESPONSE);
      expect(outcome.faultFetch.requests).toHaveLength(1);
    });

    // The budget of the call is the timeout times the attempts, and the two timers of the first test
    // above end together, so that test cannot tell which one ended the call. Here three attempts
    // fail at once and the fourth hangs: its own timeout (50 ms) ends it well before the budget
    // (200 ms), so only the timeout error of the SDK can explain the failure.
    it('is timeout when the last retry hangs after attempts that failed at once', async () => {
      const outcome = await mapThroughAdapter(
        [
          { kind: 'http-error', status: 500 },
          { kind: 'http-error', status: 500 },
          { kind: 'http-error', status: 500 },
          { kind: 'hang' },
        ],
        { timeoutMilliseconds: 50, maxRetries: 3 },
      );

      expectKeywordFallback(outcome, 'timeout', NO_RESPONSE);
      expect(outcome.faultFetch.requests).toHaveLength(4);
    });

    it('is timeout when the body stalls after the headers arrived', async () => {
      const outcome = await mapThroughAdapter(
        { kind: 'stalled-body' },
        { timeoutMilliseconds: 20, maxRetries: 0 },
      );

      expectKeywordFallback(outcome, 'timeout', NO_RESPONSE);
    });
  });

  describe('an error that no row of docs/agent.md names', () => {
    // A 302 is neither a retry nor a refusal nor a failure of the server. It is a bug or a change
    // of the API, so it is thrown, and mapGoal logs it as unexpected with the error.
    it('is thrown, and mapGoal logs it as unexpected and answers from the keywords', async () => {
      const { answer, log } = await mapThroughAdapter({ kind: 'http-error', status: 302 });

      expect(answer).toEqual(KEYWORD_ANSWER);
      expect(log.lines).toEqual([
        {
          level: 'warn',
          message: expect.any(String) as unknown,
          fields: { outcome: 'unexpected', err: expect.any(Error) as unknown },
        },
      ]);
    });
  });
});
