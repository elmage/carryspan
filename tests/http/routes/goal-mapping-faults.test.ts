import { afterEach, describe, expect, it } from 'vitest';

import { createAnthropicLlm } from '../../../src/agent/anthropic-llm.ts';
import { createCircuitBreaker } from '../../../src/agent/circuit-breaker.ts';
import type { GoalMappingAnswer } from '../../../src/agent/map-goal.ts';
import { AGENT_FAULTS } from '../../../src/domain/agent-faults.ts';
import type { FallbackReason } from '../../../src/domain/fallback-reasons.ts';
import type { App, AppServices, ServerOptions } from '../../../src/http/app.ts';
import { AGENT_SETTINGS, FULLSTACK_TYPESCRIPT_MAPPING } from '../../support/agent-fixtures.ts';
import { buildTestApp } from '../../support/build-test-app.ts';
import type { ErrorBody } from '../../support/error-body.ts';
import { type FaultFetch, createFaultFetch } from '../../support/fault-fetch.ts';
import { GOAL_MAPPING_PATH, type Spec } from '../../support/openapi-example.ts';
import { createPersonaProfile, getGoalMapping } from '../../support/path-api.ts';
import { AI_ENGINEER_RAG_TARGETS } from '../../support/persona-skill-graph.ts';
import { PINO_WARN_LEVEL, createLineCapture } from '../../support/recording-log.ts';

const FALLBACK_MESSAGE = 'goal mapped by keywords after the agent failed';
// The timeout of one attempt of the real adapter, short so the faults that wait for it end quickly.
const SHORT_TIMEOUT_MILLISECONDS = 20;

// What the network under the real adapter answers. It is a valid mapping to a template that the
// keywords of the persona's goal do not pick, so a call that reached it comes back as an answer of
// the agent: a fallback answer shows that a fault replaced the call.
const NETWORK_ANSWER = {
  kind: 'message',
  text: JSON.stringify(FULLSTACK_TYPESCRIPT_MAPPING),
} as const;

function keywordAnswer(fallbackReason: FallbackReason): GoalMappingAnswer {
  return {
    templateId: 'ai-engineer-rag',
    targets: AI_ENGINEER_RAG_TARGETS,
    rationale: null,
    source: 'fallback',
    fallbackReason,
  };
}

// The real adapter and a breaker over the given network, built as createService builds them.
function withAdapter(network: FaultFetch, allowFaults: boolean) {
  return (services: AppServices): AppServices => ({
    ...services,
    allowFaults,
    goalMappingAgent: {
      llm: createAnthropicLlm({
        settings: { ...AGENT_SETTINGS, timeoutMilliseconds: SHORT_TIMEOUT_MILLISECONDS },
        templates: services.goalTemplates,
        skillGraph: services.skillGraph,
        fetch: network.fetch,
      }),
      breaker: createCircuitBreaker(AGENT_SETTINGS),
    },
  });
}

function linesNamingAFault(lines: readonly unknown[]): unknown[] {
  return lines.filter(
    (line) => typeof line === 'object' && line !== null && 'injectedFault' in line,
  );
}

describe('x-fault on GET /skill-profiles/:id/goal-mapping', () => {
  const apps: App[] = [];

  const build = async (
    replaceServices: (services: AppServices) => AppServices,
    options?: Omit<ServerOptions, 'services'>,
  ): Promise<App> => {
    const app = await buildTestApp(options, replaceServices);
    apps.push(app);
    return app;
  };

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  describe('with ALLOW_FAULTS on', () => {
    it.each([
      ['timeout', 'timeout', 'timeout'],
      ['slow', 'timeout', 'timeout'],
      ['malformed', 'malformed', 'invalid-reply'],
      ['refusal', 'refusal', 'refusal'],
      ['unknown_skill', 'unknown_id', 'unknown-skill'],
    ] as const)(
      'x-fault: %s answers 200 from the keywords with the reason %s and never calls the network',
      async (fault, reason, outcome) => {
        const { lines, stream } = createLineCapture();
        const network = createFaultFetch(NETWORK_ANSWER);
        const app = await build(withAdapter(network, true), {
          logger: { level: 'info', stream },
        });
        const id = await createPersonaProfile(app);

        const response = await getGoalMapping(app, id, { 'x-fault': fault });

        expect(response.statusCode).toBe(200);
        expect(response.json<GoalMappingAnswer>()).toEqual(keywordAnswer(reason));
        expect(network.requests).toEqual([]);
        // One line says what failed, and that it was simulated.
        expect(linesNamingAFault(lines)).toEqual([
          expect.objectContaining({
            level: PINO_WARN_LEVEL,
            msg: FALLBACK_MESSAGE,
            outcome,
            injectedFault: fault,
          }),
        ]);
      },
    );

    it('ignores x-fault when the request also says ?agent=off: the agent was not asked, so nothing fails', async () => {
      const { lines, stream } = createLineCapture();
      const network = createFaultFetch(NETWORK_ANSWER);
      const app = await build(withAdapter(network, true), { logger: { level: 'info', stream } });
      const id = await createPersonaProfile(app);

      const response = await app.inject({
        method: 'GET',
        url: `/skill-profiles/${String(id)}/goal-mapping`,
        query: { agent: 'off' },
        headers: { 'x-fault': 'timeout' },
      });

      expect(response.statusCode).toBe(200);
      expect(response.json<GoalMappingAnswer>()).toEqual(keywordAnswer('not_requested'));
      expect(network.requests).toEqual([]);
      expect(linesNamingAFault(lines)).toEqual([]);
      // No line about a call at all: the request made none.
      expect(
        lines.filter((line) => typeof line === 'object' && line !== null && 'outcome' in line),
      ).toEqual([]);
    });

    it('still answers 400 for an invalid x-fault with ?agent=off: the headers are checked first', async () => {
      const network = createFaultFetch(NETWORK_ANSWER);
      const app = await build(withAdapter(network, true));
      const id = await createPersonaProfile(app);

      const response = await app.inject({
        method: 'GET',
        url: `/skill-profiles/${String(id)}/goal-mapping`,
        query: { agent: 'off' },
        headers: { 'x-fault': 'nonsense' },
      });

      expect(response.statusCode).toBe(400);
      expect(response.json<ErrorBody>().code).toBe('invalid-request');
      expect(network.requests).toEqual([]);
    });

    it('answers 400 for a value that is none of the five, and calls nothing', async () => {
      const network = createFaultFetch(NETWORK_ANSWER);
      const app = await build(withAdapter(network, true));
      const id = await createPersonaProfile(app);

      const response = await getGoalMapping(app, id, { 'x-fault': 'nonsense' });

      expect(response.statusCode).toBe(400);
      expect(response.json<ErrorBody>().code).toBe('invalid-request');
      expect(response.json<ErrorBody>().issues?.[0]).toMatch(/^headers\/x-fault/);
      expect(network.requests).toEqual([]);
    });

    it('calls the agent as usual when the request has no x-fault', async () => {
      const network = createFaultFetch(NETWORK_ANSWER);
      const app = await build(withAdapter(network, true));
      const id = await createPersonaProfile(app);

      const response = await getGoalMapping(app, id);

      expect(response.json()).toMatchObject({
        source: 'agent',
        templateId: 'fullstack-typescript',
      });
      expect(network.requests).toHaveLength(1);
    });

    it('answers no_key, whatever x-fault says, when the agent is off', async () => {
      const app = await build((services) => ({ ...services, allowFaults: true }));
      const id = await createPersonaProfile(app);

      const response = await getGoalMapping(app, id, { 'x-fault': 'refusal' });

      expect(response.statusCode).toBe(200);
      expect(response.json<GoalMappingAnswer>()).toEqual(keywordAnswer('no_key'));
    });

    // The breaker is the real one and every request shares it: a simulated failure that counts
    // pauses the agent for the whole service. That is the way to see the pause, and the reason
    // ALLOW_FAULTS belongs to a demo and never to a deployment.
    it('pauses the agent for every request after enough simulated timeouts in a row', async () => {
      const network = createFaultFetch(NETWORK_ANSWER);
      const app = await build(withAdapter(network, true));
      const id = await createPersonaProfile(app);
      for (let request = 0; request < AGENT_SETTINGS.circuitFailureThreshold; request += 1) {
        await getGoalMapping(app, id, { 'x-fault': 'timeout' });
      }

      const response = await getGoalMapping(app, id);

      expect(response.json<GoalMappingAnswer>()).toEqual(keywordAnswer('circuit_open'));
      expect(network.requests).toEqual([]);
    });

    // A simulated reply that arrived resets the count like a real one (docs/agent.md section 8), so
    // timeouts that are not in a row do not add up to a pause.
    it('does not pause the agent when a simulated reply comes between the timeouts', async () => {
      const network = createFaultFetch(NETWORK_ANSWER);
      const app = await build(withAdapter(network, true));
      const id = await createPersonaProfile(app);
      const oneTimeoutShort = Array.from(
        { length: AGENT_SETTINGS.circuitFailureThreshold - 1 },
        () => 'timeout',
      );
      for (const fault of [...oneTimeoutShort, 'refusal', ...oneTimeoutShort]) {
        await getGoalMapping(app, id, { 'x-fault': fault });
      }

      const response = await getGoalMapping(app, id);

      expect(response.json()).toMatchObject({ source: 'agent' });
      expect(network.requests).toHaveLength(1);
    });
  });

  describe('with ALLOW_FAULTS off', () => {
    it.each(['refusal', 'nonsense'])(
      'ignores x-fault: %s and calls the agent as usual',
      async (value) => {
        const { lines, stream } = createLineCapture();
        const network = createFaultFetch(NETWORK_ANSWER);
        const app = await build(withAdapter(network, false), {
          logger: { level: 'info', stream },
        });
        const id = await createPersonaProfile(app);

        const response = await getGoalMapping(app, id, { 'x-fault': value });

        expect(response.statusCode).toBe(200);
        expect(response.json()).toMatchObject({
          source: 'agent',
          templateId: 'fullstack-typescript',
        });
        expect(network.requests).toHaveLength(1);
        expect(linesNamingAFault(lines)).toEqual([]);
      },
    );

    // The header must not turn a real failure into the simulated one it names: the network here
    // answers text that is not JSON, and the answer says so, not that the model refused.
    it('answers with the real failure of the agent, not the fault the header names', async () => {
      const { lines, stream } = createLineCapture();
      const network = createFaultFetch({ kind: 'message', text: 'this is { not json' });
      const app = await build(withAdapter(network, false), {
        logger: { level: 'info', stream },
      });
      const id = await createPersonaProfile(app);

      const response = await getGoalMapping(app, id, { 'x-fault': 'refusal' });

      expect(response.json<GoalMappingAnswer>()).toEqual(keywordAnswer('malformed'));
      expect(network.requests).toHaveLength(1);
      expect(lines).toContainEqual(
        expect.objectContaining({ msg: FALLBACK_MESSAGE, outcome: 'invalid-reply' }),
      );
      expect(linesNamingAFault(lines)).toEqual([]);
    });
  });

  describe('the OpenAPI document', () => {
    const operationOf = async (app: App) => {
      const spec = (await app.inject({ method: 'GET', url: '/docs/json' })).json<Spec>();
      return { spec, operation: spec.paths?.[GOAL_MAPPING_PATH]?.get };
    };

    it('lists x-fault as an optional header with the five values when faults are on', async () => {
      const app = await build(withAdapter(createFaultFetch(NETWORK_ANSWER), true));

      const { operation } = await operationOf(app);

      const header = operation?.parameters?.find(({ name }) => name === 'x-fault');
      expect(header?.in).toBe('header');
      expect(header?.required ?? false).toBe(false);
      expect(header?.schema?.enum).toEqual([...AGENT_FAULTS]);
    });

    it('does not mention x-fault when faults are off', async () => {
      const app = await build(withAdapter(createFaultFetch(NETWORK_ANSWER), false));

      const { spec } = await operationOf(app);

      expect(JSON.stringify(spec)).not.toContain('x-fault');
    });
  });
});
