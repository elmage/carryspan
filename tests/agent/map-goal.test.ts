import { describe, expect, it, vi } from 'vitest';

import { createCircuitBreaker } from '../../src/agent/circuit-breaker.ts';
import { LLM_FAILURES, type LlmFailure, type LlmPort } from '../../src/agent/llm-port.ts';
import { type GoalMappingAgent, mapGoal } from '../../src/agent/map-goal.ts';
import { FALLBACK_REASONS, type FallbackReason } from '../../src/domain/fallback-reasons.ts';
import type { SkillProfile } from '../../src/domain/skill-profile.ts';
import { mapGoalByTemplate } from '../../src/domain/template-goal-mapping.ts';
import { loadGoalTemplates } from '../../src/load-goal-templates.ts';
import { loadSkillGraph } from '../../src/load-skill-graph.ts';
import { AGENT_SETTINGS, FULLSTACK_TYPESCRIPT_MAPPING } from '../support/agent-fixtures.ts';
import { FAKE_FAILED_CALL, FAKE_SUCCESS_CALL, createFakeLlm } from '../support/fake-llm.ts';
import { type ManualClock, createManualClock } from '../support/manual-clock.ts';
import { type LoggedLine, createRecordingLog } from '../support/recording-log.ts';

type Goal = SkillProfile['goal'];

const templates = loadGoalTemplates(loadSkillGraph());

const RAG_GOAL: Goal = { type: 'role', text: 'AI engineer building RAG apps' };
const UNMATCHED_GOAL: Goal = { type: 'role', text: 'Professional ballet dancer' };
const STACK_GOAL: Goal = { type: 'stack', text: 'TypeScript full stack developer' };

const FALLBACK_MESSAGE = 'goal mapped by keywords after the agent failed';
const PAUSED_MESSAGE = 'goal mapped by keywords while the agent is paused';

// Text a model could have written: it must never reach an answer or a log line.
const CANARY = 'CANARY-model-text-7f3a';

// The reason the response gives for each failure the port returns (docs/agent.md section 4).
const REASON_OF_FAILURE: readonly (readonly [LlmFailure, FallbackReason])[] = [
  ['timeout', 'timeout'],
  ['invalid-reply', 'malformed'],
  ['max-tokens', 'malformed'],
  ['refusal', 'refusal'],
  ['unknown-template', 'unknown_id'],
  ['unknown-skill', 'unknown_id'],
  ['connection', 'unavailable'],
  ['rate-limited', 'unavailable'],
  ['overloaded', 'unavailable'],
  ['server-error', 'unavailable'],
  ['auth', 'unavailable'],
  ['bad-request', 'unavailable'],
];

const FAILURES_THAT_COUNT: readonly LlmFailure[] = [
  'timeout',
  'connection',
  'rate-limited',
  'overloaded',
  'server-error',
  'auth',
  'bad-request',
];
const REPLIES_THAT_ARRIVED: readonly LlmFailure[] = [
  'refusal',
  'invalid-reply',
  'max-tokens',
  'unknown-template',
  'unknown-skill',
];

function createAgent(llm: LlmPort, clock: ManualClock = createManualClock()): GoalMappingAgent {
  return { llm, breaker: createCircuitBreaker(AGENT_SETTINGS, clock.now) };
}

// An agent whose breaker is already open; its LLM would answer, so an answer from it would show.
// A test that wants to see whether the port was reached passes its own.
function createPausedAgent(
  llm: LlmPort = createFakeLlm({ mapping: FULLSTACK_TYPESCRIPT_MAPPING }),
): GoalMappingAgent {
  const agent = createAgent(llm);
  for (let failure = 0; failure < AGENT_SETTINGS.circuitFailureThreshold; failure += 1) {
    agent.breaker.recordFailure();
  }
  return agent;
}

function fallbackAnswerFor(goal: Goal, fallbackReason: FallbackReason) {
  return {
    ...mapGoalByTemplate(goal, templates),
    rationale: null,
    source: 'fallback',
    fallbackReason,
  };
}

// Maps the goal through the same agent, one call after the other, so its breaker sees each one.
async function mapGoalTimes(agent: GoalMappingAgent, times: number): Promise<void> {
  for (let call = 0; call < times; call += 1) {
    await mapGoal(RAG_GOAL, { agent, templates }, createRecordingLog());
  }
}

describe('mapGoal', () => {
  describe('with the agent off (no key)', () => {
    it('answers with the keyword matcher and the reason no_key', async () => {
      const answer = await mapGoal(RAG_GOAL, { agent: null, templates }, createRecordingLog());

      expect(answer).toStrictEqual(fallbackAnswerFor(RAG_GOAL, 'no_key'));
      expect(answer.templateId).toBe('ai-engineer-rag');
    });

    it('answers with no template when no keyword matches, like the matcher', async () => {
      const answer = await mapGoal(
        UNMATCHED_GOAL,
        { agent: null, templates },
        createRecordingLog(),
      );

      expect(answer).toStrictEqual({
        templateId: null,
        targets: [],
        rationale: null,
        source: 'fallback',
        fallbackReason: 'no_key',
      });
    });

    it('logs nothing per request', async () => {
      const log = createRecordingLog();

      await mapGoal(RAG_GOAL, { agent: null, templates }, log);

      expect(log.lines).toEqual([]);
    });
  });

  describe('when the user did not ask for the agent', () => {
    it('answers with the keyword matcher and the reason not_requested', async () => {
      const llm = createFakeLlm({ mapping: FULLSTACK_TYPESCRIPT_MAPPING });

      const answer = await mapGoal(
        RAG_GOAL,
        { agent: createAgent(llm), templates, isAgentRequested: false },
        createRecordingLog(),
      );

      expect(answer).toStrictEqual(fallbackAnswerFor(RAG_GOAL, 'not_requested'));
    });

    it('never calls the LLM, with or without a simulated fault', async () => {
      const llm = createFakeLlm({ mapping: FULLSTACK_TYPESCRIPT_MAPPING });
      const dependencies = { agent: createAgent(llm), templates, isAgentRequested: false };

      await mapGoal(RAG_GOAL, dependencies, createRecordingLog());
      await mapGoal(RAG_GOAL, dependencies, createRecordingLog(), 'timeout');

      expect(llm.goalTexts).toEqual([]);
    });

    it('logs nothing per request, like the agent being off', async () => {
      const log = createRecordingLog();

      await mapGoal(
        RAG_GOAL,
        {
          agent: createAgent(createFakeLlm({ mapping: FULLSTACK_TYPESCRIPT_MAPPING })),
          templates,
          isAgentRequested: false,
        },
        log,
        'refusal',
      );

      expect(log.lines).toEqual([]);
    });

    it('answers not_requested, not circuit_open, while the breaker is open', async () => {
      const answer = await mapGoal(
        RAG_GOAL,
        { agent: createPausedAgent(), templates, isAgentRequested: false },
        createRecordingLog(),
      );

      expect(answer).toStrictEqual(fallbackAnswerFor(RAG_GOAL, 'not_requested'));
    });

    it('leaves an open breaker open', async () => {
      const agent = createPausedAgent();

      await mapGoal(RAG_GOAL, { agent, templates, isAgentRequested: false }, createRecordingLog());

      expect(agent.breaker.isOpen()).toBe(true);
    });

    it('does not ask the breaker anything and tells it nothing', async () => {
      const calls: string[] = [];
      const spyBreaker: GoalMappingAgent['breaker'] = {
        isOpen: () => {
          calls.push('isOpen');
          return false;
        },
        recordSuccess: () => {
          calls.push('recordSuccess');
        },
        recordFailure: () => {
          calls.push('recordFailure');
        },
      };
      const agent: GoalMappingAgent = {
        llm: createFakeLlm({ failure: 'timeout' }),
        breaker: spyBreaker,
      };

      await mapGoal(RAG_GOAL, { agent, templates, isAgentRequested: false }, createRecordingLog());

      expect(calls).toEqual([]);
    });

    it('answers not_requested, not no_key, when the agent is off as well', async () => {
      const answer = await mapGoal(
        RAG_GOAL,
        { agent: null, templates, isAgentRequested: false },
        createRecordingLog(),
      );

      expect(answer).toStrictEqual(fallbackAnswerFor(RAG_GOAL, 'not_requested'));
    });

    it('asks the agent when isAgentRequested is true', async () => {
      const llm = createFakeLlm({ mapping: FULLSTACK_TYPESCRIPT_MAPPING });

      const answer = await mapGoal(
        RAG_GOAL,
        { agent: createAgent(llm), templates, isAgentRequested: true },
        createRecordingLog(),
      );

      expect(answer.source).toBe('agent');
      expect(llm.goalTexts).toEqual([RAG_GOAL.text]);
    });
  });

  describe('with an LLM', () => {
    it('answers with the mapping of the agent and its rationale, and no fallback reason', async () => {
      const llm = createFakeLlm({ mapping: FULLSTACK_TYPESCRIPT_MAPPING });

      const answer = await mapGoal(
        RAG_GOAL,
        { agent: createAgent(llm), templates },
        createRecordingLog(),
      );

      expect(answer).toStrictEqual({ ...FULLSTACK_TYPESCRIPT_MAPPING, source: 'agent' });
      expect(llm.goalTexts).toEqual([RAG_GOAL.text]);
    });

    it('logs one info line with the facts of the call', async () => {
      const log = createRecordingLog();
      const llm = createFakeLlm({ mapping: FULLSTACK_TYPESCRIPT_MAPPING });

      await mapGoal(RAG_GOAL, { agent: createAgent(llm), templates }, log);

      expect(log.lines).toEqual([
        {
          level: 'info',
          message: 'goal mapped by the agent',
          fields: { ...FAKE_SUCCESS_CALL, outcome: 'success' },
        },
      ]);
    });

    it('has a reason for every failure the port can return', () => {
      expect(REASON_OF_FAILURE.map(([failure]) => failure).toSorted()).toEqual(
        [...LLM_FAILURES].toSorted(),
      );
    });

    it.each(REASON_OF_FAILURE)(
      'falls back to the keyword matcher after %s, with the reason %s',
      async (failure, reason) => {
        const log = createRecordingLog();
        const llm = createFakeLlm({ failure });

        const answer = await mapGoal(RAG_GOAL, { agent: createAgent(llm), templates }, log);

        expect(answer).toStrictEqual(fallbackAnswerFor(RAG_GOAL, reason));
        expect(log.lines).toEqual([
          {
            level: 'warn',
            message: FALLBACK_MESSAGE,
            fields: { ...FAKE_FAILED_CALL, outcome: failure },
          },
        ]);
      },
    );

    it('falls back with the reason unavailable when the port throws before it returns a promise', async () => {
      const log = createRecordingLog();
      const thrown = new TypeError('thrown before any promise exists');
      const llm: LlmPort = {
        mapGoal: vi.fn<LlmPort['mapGoal']>().mockImplementation(() => {
          throw thrown;
        }),
      };

      const answer = await mapGoal(RAG_GOAL, { agent: createAgent(llm), templates }, log);

      expect(answer).toStrictEqual(fallbackAnswerFor(RAG_GOAL, 'unavailable'));
      expect(log.lines).toEqual([
        {
          level: 'warn',
          message: FALLBACK_MESSAGE,
          fields: { outcome: 'unexpected', err: thrown },
        },
      ]);
    });

    it('falls back with the reason unavailable when the port throws', async () => {
      const log = createRecordingLog();
      const thrown = new Error('the port is broken');
      const llm = createFakeLlm({ throws: thrown });

      const answer = await mapGoal(RAG_GOAL, { agent: createAgent(llm), templates }, log);

      expect(answer).toStrictEqual(fallbackAnswerFor(RAG_GOAL, 'unavailable'));
      expect(log.lines).toEqual([
        {
          level: 'warn',
          message: FALLBACK_MESSAGE,
          fields: { outcome: 'unexpected', err: thrown },
        },
      ]);
    });

    it.each([
      ['a success', { mapping: FULLSTACK_TYPESCRIPT_MAPPING }],
      ['a failure', { failure: 'timeout' }],
    ] as const)('never logs the goal text after %s', async (_description, behavior) => {
      const log = createRecordingLog();

      await mapGoal(RAG_GOAL, { agent: createAgent(createFakeLlm(behavior)), templates }, log);

      expect(JSON.stringify(log.lines)).not.toContain(RAG_GOAL.text);
    });

    it('builds the answer of the agent from the validated fields only', async () => {
      const mappingWithExtraFields = {
        ...FULLSTACK_TYPESCRIPT_MAPPING,
        rawText: CANARY,
        targets: FULLSTACK_TYPESCRIPT_MAPPING.targets.map((target) => ({
          ...target,
          note: CANARY,
        })),
      };
      const log = createRecordingLog();
      const llm = createFakeLlm({ mapping: mappingWithExtraFields });

      const answer = await mapGoal(RAG_GOAL, { agent: createAgent(llm), templates }, log);

      expect(answer).toStrictEqual({ ...FULLSTACK_TYPESCRIPT_MAPPING, source: 'agent' });
      expect(JSON.stringify({ answer, lines: log.lines })).not.toContain(CANARY);
    });
  });

  // A request may ask for a simulated failure (docs/agent.md section 8). The route passes the fault
  // only when the service allows faults; mapGoal hands it to the port and says so in its log lines.
  describe('a requested fault', () => {
    const FAULT = 'timeout';
    const THROWN = new Error('the port is broken');

    it('is passed to the port', async () => {
      const llm = createFakeLlm({ failure: 'refusal' });

      await mapGoal(
        RAG_GOAL,
        { agent: createAgent(llm), templates },
        createRecordingLog(),
        'refusal',
      );

      expect(llm.faults).toEqual(['refusal']);
    });

    it('answers with the fallback of the failure that the port returns for it', async () => {
      const llm = createFakeLlm({ failure: 'refusal' });

      const answer = await mapGoal(
        RAG_GOAL,
        { agent: createAgent(llm), templates },
        createRecordingLog(),
        'refusal',
      );

      expect(answer).toStrictEqual(fallbackAnswerFor(RAG_GOAL, 'refusal'));
    });

    it('is not passed when the request asked for none', async () => {
      const llm = createFakeLlm({ mapping: FULLSTACK_TYPESCRIPT_MAPPING });

      await mapGoal(RAG_GOAL, { agent: createAgent(llm), templates }, createRecordingLog());

      expect(llm.faults).toEqual([undefined]);
    });

    // Every line of a faulted request says so, so a log reader never takes a simulated failure for
    // a real one.
    interface FaultedRequestCase {
      readonly description: string;
      readonly createAgentFor: () => GoalMappingAgent;
      readonly line: LoggedLine;
    }
    const LINES_OF_A_FAULTED_REQUEST: readonly FaultedRequestCase[] = [
      {
        description: 'a success',
        createAgentFor: () => createAgent(createFakeLlm({ mapping: FULLSTACK_TYPESCRIPT_MAPPING })),
        line: {
          level: 'info',
          message: 'goal mapped by the agent',
          fields: { ...FAKE_SUCCESS_CALL, outcome: 'success', injectedFault: FAULT },
        },
      },
      {
        description: 'a failure',
        createAgentFor: () => createAgent(createFakeLlm({ failure: 'timeout' })),
        line: {
          level: 'warn',
          message: FALLBACK_MESSAGE,
          fields: { ...FAKE_FAILED_CALL, outcome: 'timeout', injectedFault: FAULT },
        },
      },
      {
        description: 'a port that throws',
        createAgentFor: () => createAgent(createFakeLlm({ throws: THROWN })),
        line: {
          level: 'warn',
          message: FALLBACK_MESSAGE,
          fields: { outcome: 'unexpected', err: THROWN, injectedFault: FAULT },
        },
      },
      {
        description: 'an open breaker',
        createAgentFor: () => createPausedAgent(),
        line: {
          level: 'info',
          message: PAUSED_MESSAGE,
          fields: { outcome: 'circuit-open', injectedFault: FAULT },
        },
      },
    ];

    it.each(LINES_OF_A_FAULTED_REQUEST)(
      'is named in the one line written after $description',
      async ({ createAgentFor, line }) => {
        const log = createRecordingLog();

        await mapGoal(RAG_GOAL, { agent: createAgentFor(), templates }, log, FAULT);

        expect(log.lines).toEqual([line]);
      },
    );

    it('adds no injectedFault field to the line of a request that asked for none', async () => {
      const log = createRecordingLog();
      const agent = createAgent(createFakeLlm({ failure: 'timeout' }));

      await mapGoal(RAG_GOAL, { agent, templates }, log);

      expect(log.lines[0]?.fields).not.toHaveProperty('injectedFault');
    });

    it('never reaches the port while the breaker is open', async () => {
      const llm = createFakeLlm({ mapping: FULLSTACK_TYPESCRIPT_MAPPING });

      const answer = await mapGoal(
        RAG_GOAL,
        { agent: createPausedAgent(llm), templates },
        createRecordingLog(),
        FAULT,
      );

      expect(answer).toStrictEqual(fallbackAnswerFor(RAG_GOAL, 'circuit_open'));
      expect(llm.faults).toEqual([]);
    });

    it('answers no_key and logs nothing when the agent is off', async () => {
      const log = createRecordingLog();

      const answer = await mapGoal(RAG_GOAL, { agent: null, templates }, log, FAULT);

      expect(answer).toStrictEqual(fallbackAnswerFor(RAG_GOAL, 'no_key'));
      expect(log.lines).toEqual([]);
    });
  });

  describe('the circuit breaker', () => {
    const THRESHOLD = AGENT_SETTINGS.circuitFailureThreshold;

    it.each(FAILURES_THAT_COUNT)(
      'answers circuit_open without calling the LLM after the threshold of %s failures in a row',
      async (failure) => {
        const llm = createFakeLlm({ failure });
        const agent = createAgent(llm);
        await mapGoalTimes(agent, THRESHOLD);
        const log = createRecordingLog();

        const answer = await mapGoal(RAG_GOAL, { agent, templates }, log);

        expect(answer).toStrictEqual(fallbackAnswerFor(RAG_GOAL, 'circuit_open'));
        expect(llm.goalTexts).toHaveLength(THRESHOLD);
        expect(log.lines).toEqual([
          { level: 'info', message: PAUSED_MESSAGE, fields: { outcome: 'circuit-open' } },
        ]);
      },
    );

    it('counts a port that throws toward the breaker', async () => {
      const llm = createFakeLlm({ throws: new Error('the port is broken') });
      const agent = createAgent(llm);
      await mapGoalTimes(agent, THRESHOLD);

      const answer = await mapGoal(RAG_GOAL, { agent, templates }, createRecordingLog());

      expect(answer).toStrictEqual(fallbackAnswerFor(RAG_GOAL, 'circuit_open'));
      expect(llm.goalTexts).toHaveLength(THRESHOLD);
    });

    it.each(REPLIES_THAT_ARRIVED)(
      'keeps calling the LLM after any number of %s replies: the API is up',
      async (failure) => {
        const llm = createFakeLlm({ failure });

        await mapGoalTimes(createAgent(llm), 5);

        expect(llm.goalTexts).toHaveLength(5);
      },
    );

    // The two sequences below are written for a threshold of 3: two failures, a reset, two more.
    it('starts the count again after a reply that arrived', async () => {
      const llm = createFakeLlm(
        { failure: 'timeout' },
        { failure: 'timeout' },
        { failure: 'refusal' },
        { failure: 'timeout' },
        { failure: 'timeout' },
      );

      await mapGoalTimes(createAgent(llm), 6);

      expect(llm.goalTexts).toHaveLength(6);
    });

    it('starts the count again after a success', async () => {
      const llm = createFakeLlm(
        { failure: 'timeout' },
        { failure: 'timeout' },
        { mapping: FULLSTACK_TYPESCRIPT_MAPPING },
        { failure: 'timeout' },
        { failure: 'timeout' },
      );

      await mapGoalTimes(createAgent(llm), 6);

      expect(llm.goalTexts).toHaveLength(6);
    });

    it('calls the LLM again once the pause is over, and answers from it', async () => {
      const clock = createManualClock();
      const llm = createFakeLlm(
        { failure: 'timeout' },
        { failure: 'timeout' },
        { failure: 'timeout' },
        { mapping: FULLSTACK_TYPESCRIPT_MAPPING },
      );
      const agent = createAgent(llm, clock);
      await mapGoalTimes(agent, THRESHOLD);

      clock.advance(AGENT_SETTINGS.circuitOpenMilliseconds - 1);
      const answerDuringThePause = await mapGoal(
        RAG_GOAL,
        { agent, templates },
        createRecordingLog(),
      );
      clock.advance(1);
      const answerAfterThePause = await mapGoal(
        RAG_GOAL,
        { agent, templates },
        createRecordingLog(),
      );

      expect(answerDuringThePause).toStrictEqual(fallbackAnswerFor(RAG_GOAL, 'circuit_open'));
      expect(answerAfterThePause).toStrictEqual({
        ...FULLSTACK_TYPESCRIPT_MAPPING,
        source: 'agent',
      });
      expect(llm.goalTexts).toHaveLength(4);
    });
  });

  describe('the fallback answer', () => {
    // One way to reach each reason. The paused agent's LLM would answer, so a call would show. The
    // last element is isAgentRequested, true when left out.
    const AGENT_FOR_REASON: readonly (readonly [
      FallbackReason,
      () => GoalMappingAgent | null,
      boolean?,
    ])[] = [
      ['no_key', () => null],
      ['timeout', () => createAgent(createFakeLlm({ failure: 'timeout' }))],
      ['malformed', () => createAgent(createFakeLlm({ failure: 'invalid-reply' }))],
      ['refusal', () => createAgent(createFakeLlm({ failure: 'refusal' }))],
      ['unknown_id', () => createAgent(createFakeLlm({ failure: 'unknown-skill' }))],
      ['unavailable', () => createAgent(createFakeLlm({ throws: new Error('broken') }))],
      ['circuit_open', createPausedAgent],
      [
        'not_requested',
        () => createAgent(createFakeLlm({ mapping: FULLSTACK_TYPESCRIPT_MAPPING })),
        false,
      ],
    ];
    const CASES = AGENT_FOR_REASON.flatMap(([reason, createAgentFor, isAgentRequested]) =>
      [RAG_GOAL, UNMATCHED_GOAL, STACK_GOAL].map(
        (goal) => [reason, goal.text, goal, createAgentFor, isAgentRequested] as const,
      ),
    );

    it('is reached for every fallback reason', () => {
      expect(AGENT_FOR_REASON.map(([reason]) => reason).toSorted()).toEqual(
        [...FALLBACK_REASONS].toSorted(),
      );
    });

    it.each(CASES)(
      'is what the keyword matcher returns on its own, after %s, for "%s"',
      async (reason, _goalText, goal, createAgentFor, isAgentRequested) => {
        const answer = await mapGoal(
          goal,
          { agent: createAgentFor(), templates, isAgentRequested },
          createRecordingLog(),
        );

        const { templateId, targets, ...provenance } = answer;
        expect({ templateId, targets }).toStrictEqual(mapGoalByTemplate(goal, templates));
        expect(provenance).toStrictEqual({
          rationale: null,
          source: 'fallback',
          fallbackReason: reason,
        });
      },
    );
  });
});
