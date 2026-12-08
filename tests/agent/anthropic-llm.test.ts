import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { createAnthropicLlm } from '../../src/agent/anthropic-llm.ts';
import { createCircuitBreaker } from '../../src/agent/circuit-breaker.ts';
import { FAILURE_POLICY } from '../../src/agent/failure-policy.ts';
import { buildGoalMappingPrompt } from '../../src/agent/goal-mapping-prompt.ts';
import type { LlmCall, LlmFailure, LlmGoalMapping } from '../../src/agent/llm-port.ts';
import { mapGoal } from '../../src/agent/map-goal.ts';
import type { AgentSettings } from '../../src/config.ts';
import type { FallbackReason } from '../../src/domain/fallback-reasons.ts';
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
import { createRecordingLog, textOfLogged } from '../support/recording-log.ts';

const skillGraph = loadSkillGraph();
const templates = loadGoalTemplates(skillGraph);

// The keywords pick backend-python for this goal, and FULLSTACK_TYPESCRIPT_MAPPING picks another
// template, so an answer tells by its template whether the agent or the keywords produced it.
const GOAL = { type: 'role', text: 'Backend developer in Python' } as const;

function keywordAnswerFor(fallbackReason: FallbackReason) {
  return {
    ...mapGoalByTemplate(GOAL, templates),
    rationale: null,
    source: 'fallback',
    fallbackReason,
  };
}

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
  const breaker = createCircuitBreaker(AGENT_SETTINGS);
  const log = createRecordingLog();
  const answer = await mapGoal(GOAL, { agent: { llm, breaker }, templates }, log);
  return { answer, log, faultFetch };
}

// What a log line knows about a call besides the model and the latency, which every line has.
type CallFacts = Omit<LlmCall, 'model' | 'latencyMilliseconds'>;

// What a call that got a complete reply knows, for the tests that end in a failure of the reply.
const REPLY_FACTS: CallFacts = {
  requestId: REQUEST_ID,
  attempts: 1,
  inputTokens: FAULT_INPUT_TOKENS,
  outputTokens: FAULT_OUTPUT_TOKENS,
  stopReason: 'end_turn',
};

// What a call that got no usable response knows: no tokens, no stop reason.
const NO_RESPONSE: CallFacts = {
  requestId: null,
  attempts: 1,
  inputTokens: null,
  outputTokens: null,
  stopReason: null,
};

// Every failure ends the same way (docs/agent.md section 4): the keyword answer with the reason of
// the policy table, and one warning that names the failure and carries what the call knew.
function expectKeywordFallback(
  outcome: Awaited<ReturnType<typeof mapThroughAdapter>>,
  failure: LlmFailure,
  facts: CallFacts,
): void {
  expect(outcome.answer).toEqual(keywordAnswerFor(FAILURE_POLICY[failure].reason));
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
        attempts: 1,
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
            attempts: 1,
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

    // Every fault test ends the call with the signal of the attempt, so this header is the only
    // proof that the SDK's own timeout comes from the settings and not from its default of ten
    // minutes. That timeout ends with the headers; the signal covers the body.
    it('gives the SDK client the timeout of the settings', async () => {
      const { llm, faultFetch } = createLlm(replyFault(FULLSTACK_TYPESCRIPT_MAPPING));

      await llm.mapGoal(GOAL.text);

      expect(faultFetch.requests[0]?.headers['x-stainless-timeout']).toBe(
        String(AGENT_SETTINGS.timeoutMilliseconds / 1000),
      );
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

    // The SDK parses the envelope itself and its SyntaxError quotes the text it could not parse, so
    // the adapter must not let it out as an unexpected error.
    it('is invalid-reply, and not retried, when the envelope of a 200 is not JSON', async () => {
      const outcome = await mapThroughAdapter({ kind: 'garbled-body', text: '{"id":"msg_x","con' });

      expectKeywordFallback(outcome, 'invalid-reply', NO_RESPONSE);
      expect(outcome.faultFetch.requests).toHaveLength(1);
    });

    it('is unknown-skill when a target skill id is not in data/skills.json', async () => {
      const outcome = await mapThroughAdapter(
        replyFault({ ...FULLSTACK_TYPESCRIPT_MAPPING, targets: [{ skillId: 999_999, level: 3 }] }),
      );

      expectKeywordFallback(outcome, 'unknown-skill', REPLY_FACTS);
    });

    it.each([
      ['text that is not JSON', replyFault('this is { not json')],
      ['an invalid reply', replyFault({ ...FULLSTACK_TYPESCRIPT_MAPPING, reasoning: 'hmm' })],
      ['an unknown template', replyFault({ ...FULLSTACK_TYPESCRIPT_MAPPING, templateId: 'nope' })],
      ['a refusal', replyFault(FULLSTACK_TYPESCRIPT_MAPPING, 'refusal')],
    ] as const)(
      'is not retried after %s: the same request would get the same answer',
      async (_description, fault) => {
        const { faultFetch } = await mapThroughAdapter(fault);

        expect(faultFetch.requests).toHaveLength(1);
      },
    );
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

        expectKeywordFallback(outcome, 'invalid-reply', { ...REPLY_FACTS, stopReason });
      },
    );
  });

  describe('an HTTP error', () => {
    const HTTP_REQUEST_ID = 'req_fault_http';
    // The attempts are what the retry policy makes of the status: a 5xx is tried twice, any 4xx
    // once. The SDK itself would also retry 408, 409 and 429, so those rows pin that it does not.
    const rows: readonly {
      readonly status: number;
      readonly failure: LlmFailure;
      readonly attempts: number;
    }[] = [
      { status: 429, failure: 'rate-limited', attempts: 1 },
      { status: 529, failure: 'overloaded', attempts: 2 },
      { status: 500, failure: 'server-error', attempts: 2 },
      { status: 503, failure: 'server-error', attempts: 2 },
      { status: 401, failure: 'auth', attempts: 1 },
      { status: 403, failure: 'auth', attempts: 1 },
      { status: 400, failure: 'bad-request', attempts: 1 },
      { status: 404, failure: 'bad-request', attempts: 1 },
      { status: 408, failure: 'bad-request', attempts: 1 },
      { status: 409, failure: 'bad-request', attempts: 1 },
      { status: 422, failure: 'bad-request', attempts: 1 },
    ];

    it.each(rows)('$status is $failure after $attempts attempt(s)', async (row) => {
      const outcome = await mapThroughAdapter({
        kind: 'http-error',
        status: row.status,
        requestId: HTTP_REQUEST_ID,
      });

      expectKeywordFallback(outcome, row.failure, {
        ...NO_RESPONSE,
        attempts: row.attempts,
        requestId: HTTP_REQUEST_ID,
      });
      expect(outcome.faultFetch.requests).toHaveLength(row.attempts);
    });

    // 4 requests would mean that the SDK retried inside each attempt of the adapter.
    it('is retried once when the server fails, by the adapter and not by the SDK as well', async () => {
      const { faultFetch } = await mapThroughAdapter({ kind: 'http-error', status: 500 });

      expect(faultFetch.requests).toHaveLength(2);
    });

    // The SDK would obey a Retry-After of this length and make the GET wait for it.
    it('is rate-limited at once, whatever Retry-After asks for', async () => {
      const outcome = await mapThroughAdapter({
        kind: 'http-error',
        status: 429,
        requestId: HTTP_REQUEST_ID,
        retryAfterMilliseconds: 30_000,
      });

      expectKeywordFallback(outcome, 'rate-limited', {
        ...NO_RESPONSE,
        requestId: HTTP_REQUEST_ID,
      });
      expect(outcome.faultFetch.requests).toHaveLength(1);
    });
  });

  describe('the retry', () => {
    const FIRST_ATTEMPT_REQUEST_ID = 'req_first_attempt';
    const SECOND_ATTEMPT_ANSWERS: readonly (readonly [string, Fault])[] = [
      ['a 500', { kind: 'http-error', status: 500, requestId: FIRST_ATTEMPT_REQUEST_ID }],
      ['a 529', { kind: 'http-error', status: 529, requestId: FIRST_ATTEMPT_REQUEST_ID }],
      ['a dropped connection', { kind: 'network-error' }],
      // The SDK wraps a body that fails after the headers as a dropped connection.
      ['a body that breaks after the headers', { kind: 'broken-body' }],
    ];

    it.each(SECOND_ATTEMPT_ANSWERS)(
      'gives the reply of the second attempt after %s, and counts both attempts',
      async (_description, firstFault) => {
        const { llm, faultFetch } = createLlm([
          firstFault,
          replyFault(FULLSTACK_TYPESCRIPT_MAPPING),
        ]);

        const result = await llm.mapGoal(GOAL.text);

        expect(result.ok && result.mapping).toEqual(FULLSTACK_TYPESCRIPT_MAPPING);
        expect(result.call.attempts).toBe(2);
        // The id of the last attempt, not of the failed one before it.
        expect(result.call.requestId).toBe(REQUEST_ID);
        expect(faultFetch.requests).toHaveLength(2);
      },
    );

    // The SDK ends its own timeout with the headers, so only a signal made for each attempt gives
    // the retry its full time. One signal for the whole call would end it after 200 ms, and the
    // second attempt would be called a timeout though it answered in time.
    it('gives each attempt its own timeout', async () => {
      const { llm, faultFetch } = createLlm(
        [
          { kind: 'http-error', status: 500, delayMilliseconds: 130 },
          {
            kind: 'message',
            text: JSON.stringify(FULLSTACK_TYPESCRIPT_MAPPING),
            requestId: REQUEST_ID,
            delayMilliseconds: 100,
          },
        ],
        { timeoutMilliseconds: 200 },
      );

      const result = await llm.mapGoal(GOAL.text);

      expect(result.ok && result.mapping).toEqual(FULLSTACK_TYPESCRIPT_MAPPING);
      expect(result.call.attempts).toBe(2);
      expect(faultFetch.requests).toHaveLength(2);
    });

    it('is timeout when the second attempt hangs after a 500', async () => {
      const outcome = await mapThroughAdapter(
        [{ kind: 'http-error', status: 500 }, { kind: 'hang' }],
        { timeoutMilliseconds: 50 },
      );

      expectKeywordFallback(outcome, 'timeout', { ...NO_RESPONSE, attempts: 2 });
      expect(outcome.faultFetch.requests).toHaveLength(2);
    });

    it('makes one more attempt than the settings allow retries, never more', async () => {
      const { faultFetch } = await mapThroughAdapter({ kind: 'network-error' }, { maxRetries: 2 });

      expect(faultFetch.requests).toHaveLength(3);
    });

    it('makes a single attempt when the settings allow no retries', async () => {
      const { faultFetch } = await mapThroughAdapter(
        { kind: 'http-error', status: 500 },
        { maxRetries: 0 },
      );

      expect(faultFetch.requests).toHaveLength(1);
    });
  });

  describe('no answer', () => {
    it('is timeout when the server does not answer within the timeout of the settings, and is not retried', async () => {
      const outcome = await mapThroughAdapter({ kind: 'hang' }, { timeoutMilliseconds: 20 });

      expectKeywordFallback(outcome, 'timeout', NO_RESPONSE);
      expect(outcome.faultFetch.requests).toHaveLength(1);
    });

    // The SDK reads the text of a connect error and calls it a timeout before the timeout of the
    // attempt has fired. It is no more worth a second try than any other timeout.
    it('is timeout, and not retried, when the connection cannot be opened in time', async () => {
      const outcome = await mapThroughAdapter({ kind: 'connect-timeout' });

      expectKeywordFallback(outcome, 'timeout', NO_RESPONSE);
      expect(outcome.faultFetch.requests).toHaveLength(1);
    });

    it('is connection when the connection drops, after one retry', async () => {
      const outcome = await mapThroughAdapter({ kind: 'network-error' });

      expectKeywordFallback(outcome, 'connection', { ...NO_RESPONSE, attempts: 2 });
      expect(outcome.faultFetch.requests).toHaveLength(2);
    });

    // The commonest drop of a slow call: the headers came, the body did not. The SDK wraps the
    // failed read as a connection error; if a release stops doing that, this fails.
    it('is connection when the body breaks after the headers, after one retry', async () => {
      const outcome = await mapThroughAdapter({ kind: 'broken-body' });

      expectKeywordFallback(outcome, 'connection', { ...NO_RESPONSE, attempts: 2 });
      expect(outcome.faultFetch.requests).toHaveLength(2);
    });

    // The SDK's own timeout ends with the response headers, so only the signal of the attempt ends
    // a body that stalls.
    it('is timeout when the body stalls after the headers arrived, and is not retried', async () => {
      const outcome = await mapThroughAdapter(
        { kind: 'stalled-body' },
        { timeoutMilliseconds: 20 },
      );

      expectKeywordFallback(outcome, 'timeout', NO_RESPONSE);
      expect(outcome.faultFetch.requests).toHaveLength(1);
    });
  });

  describe('an error that no row of docs/agent.md names', () => {
    // A 302 is neither a retry nor a refusal nor a failure of the server. It is a bug or a change
    // of the API, so it is thrown, and mapGoal logs it as unexpected with the error.
    it('is thrown, and mapGoal logs it as unexpected and answers from the keywords', async () => {
      const { answer, log, faultFetch } = await mapThroughAdapter({
        kind: 'http-error',
        status: 302,
      });

      expect(answer).toEqual(keywordAnswerFor('unavailable'));
      expect(log.lines).toEqual([
        {
          level: 'warn',
          message: expect.any(String) as unknown,
          fields: { outcome: 'unexpected', err: expect.any(Error) as unknown },
        },
      ]);
      expect(faultFetch.requests).toHaveLength(1);
    });

    // A proxy or a captive portal can answer 200 with a page. The SDK hands over text that is not
    // labelled JSON as it is, and the adapter finds no message in it. That is a failure of the
    // network and not a reply of the model, so it counts toward the breaker as `unexpected`.
    it('is thrown for a 200 that is not labelled JSON, without a word of its body in the log', async () => {
      const page = '<html>sign in to the network, CANARY-page</html>';

      const { answer, log, faultFetch } = await mapThroughAdapter({
        kind: 'garbled-body',
        text: page,
        contentType: 'text/html',
      });

      expect(answer).toEqual(keywordAnswerFor('unavailable'));
      expect(log.lines).toEqual([
        {
          level: 'warn',
          message: expect.any(String) as unknown,
          fields: { outcome: 'unexpected', err: expect.any(TypeError) as unknown },
        },
      ]);
      expect(textOfLogged(log.lines)).not.toContain('CANARY');
      expect(faultFetch.requests).toHaveLength(1);
    });
  });

  describe('text from the model that the validator did not accept', () => {
    // Text the model could have written. It reaches neither the answer nor a log line: V8 quotes
    // the text it cannot parse in the message of a SyntaxError, and a rejected reply is dropped whole.
    const CANARY_PREFIX = 'CANARY';
    const CANARY = `${CANARY_PREFIX}-model-text-7f3a`;
    const CANARY_REPLIES: readonly (readonly [string, Fault])[] = [
      ['text that is not JSON', replyFault(`{ not json ${CANARY}`)],
      [
        'an envelope that is not JSON',
        // V8 quotes the source only in an "Unexpected token" message, so the body fails on its
        // first character.
        { kind: 'garbled-body', text: CANARY },
      ],
      [
        'a key nobody asked for',
        replyFault({ ...FULLSTACK_TYPESCRIPT_MAPPING, reasoning: CANARY }),
      ],
      [
        'a rationale that is too long',
        replyFault({ ...FULLSTACK_TYPESCRIPT_MAPPING, rationale: CANARY + 'x'.repeat(300) }),
      ],
      [
        'a template id that does not exist',
        replyFault({ ...FULLSTACK_TYPESCRIPT_MAPPING, templateId: CANARY }),
      ],
      [
        'a reply that was cut off',
        replyFault({ ...FULLSTACK_TYPESCRIPT_MAPPING, rationale: CANARY }, 'max_tokens'),
      ],
      ['a refusal', replyFault({ ...FULLSTACK_TYPESCRIPT_MAPPING, rationale: CANARY }, 'refusal')],
    ];

    it.each(CANARY_REPLIES)('is dropped after %s', async (_description, fault) => {
      const { answer, log } = await mapThroughAdapter(fault);

      expect(answer.source).toBe('fallback');
      // The prefix is enough, and it has to be: the message of a SyntaxError quotes a window of ten
      // characters of the text it cannot parse, not all of it.
      expect(textOfLogged({ answer, lines: log.lines })).not.toContain(CANARY_PREFIX);
    });
  });

  // A request may ask for a failure with the x-fault header (docs/agent.md section 8). The network
  // here answers with a valid mapping, so a call that reached it would succeed: each test below
  // fails unless the fault replaced the call.
  describe('a simulated fault', () => {
    const NETWORK_ANSWER = replyFault(FULLSTACK_TYPESCRIPT_MAPPING);
    // Nothing was sent to a model, so no tokens were used.
    const NO_TOKENS = { inputTokens: 0, outputTokens: 0 } as const;

    it.each([
      ['malformed', 'invalid-reply', 'end_turn'],
      ['refusal', 'refusal', 'refusal'],
      ['unknown_skill', 'unknown-skill', 'end_turn'],
    ] as const)(
      '%s is %s, judged by the code that judges a real reply',
      async (fault, failure, stopReason) => {
        const { llm, faultFetch } = createLlm(NETWORK_ANSWER);

        const result = await llm.mapGoal(GOAL.text, fault);

        expect(result).toEqual({
          ok: false,
          failure,
          call: {
            requestId: `req_simulated_${fault}`,
            model: AGENT_SETTINGS.model,
            attempts: 1,
            latencyMilliseconds: expect.any(Number) as unknown,
            ...NO_TOKENS,
            stopReason,
          },
        });
        expect(faultFetch.requests).toEqual([]);
      },
    );

    it.each(['timeout', 'slow'] as const)(
      '%s is timeout after one attempt, with no response facts',
      async (fault) => {
        const { llm, faultFetch } = createLlm(NETWORK_ANSWER, { timeoutMilliseconds: 20 });

        const result = await llm.mapGoal(GOAL.text, fault);

        expect(result).toEqual({
          ok: false,
          failure: 'timeout',
          call: {
            ...NO_RESPONSE,
            model: AGENT_SETTINGS.model,
            latencyMilliseconds: expect.any(Number) as unknown,
          },
        });
        expect(faultFetch.requests).toEqual([]);
      },
    );

    it('calls the network as usual when there is no fault', async () => {
      const { llm, faultFetch } = createLlm(NETWORK_ANSWER);

      const result = await llm.mapGoal(GOAL.text);

      expect(result.ok).toBe(true);
      expect(faultFetch.requests).toHaveLength(1);
    });
  });
});
