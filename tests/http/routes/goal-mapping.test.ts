import { afterEach, describe, expect, it } from 'vitest';

import { createCircuitBreaker } from '../../../src/agent/circuit-breaker.ts';
import { validateGoalMappingReply } from '../../../src/agent/goal-mapping-reply.ts';
import type { LlmFailure } from '../../../src/agent/llm-port.ts';
import type { GoalMappingAnswer } from '../../../src/agent/map-goal.ts';
import type { FallbackReason } from '../../../src/domain/fallback-reasons.ts';
import type { LearningPath } from '../../../src/domain/learning-path.ts';
import type { SkillProfile } from '../../../src/domain/skill-profile.ts';
import type { App, AppServices, ServerOptions } from '../../../src/http/app.ts';
import { goalMappingResponseSchema } from '../../../src/http/schemas/goal-mapping.ts';
import { loadGoalTemplates } from '../../../src/load-goal-templates.ts';
import { loadSkillGraph } from '../../../src/load-skill-graph.ts';
import { AGENT_SETTINGS, FULLSTACK_TYPESCRIPT_MAPPING } from '../../support/agent-fixtures.ts';
import { buildTestApp } from '../../support/build-test-app.ts';
import type { ErrorBody } from '../../support/error-body.ts';
import { type FakeLlm, createFakeLlm } from '../../support/fake-llm.ts';
import {
  GOAL_MAPPING_PATH,
  type Spec,
  exampleBody,
  responseExamples,
} from '../../support/openapi-example.ts';
import { postLearningPath } from '../../support/path-api.ts';
import {
  findDuplicateSkillIds,
  findPrerequisiteViolations,
} from '../../support/path-invariants.ts';
import { AI_ENGINEER_RAG_TARGETS, PERSONA_SKILLS } from '../../support/persona-skill-graph.ts';
import { createLineCapture } from '../../support/recording-log.ts';

const UNUSED_PROFILE_ID = 4_242;
const skillGraph = loadSkillGraph();
const templates = loadGoalTemplates(skillGraph);

function profileWithGoal(type: SkillProfile['goal']['type'], text: string): object {
  return { skills: PERSONA_SKILLS, goal: { type, text }, dailyMinutes: 60 };
}

describe('goal mapping routes', () => {
  const apps: App[] = [];

  const build = async (
    replaceServices?: (services: AppServices) => AppServices,
    options?: Omit<ServerOptions, 'services'>,
  ): Promise<App> => {
    const app = await buildTestApp(options, replaceServices);
    apps.push(app);
    return app;
  };

  const createProfile = async (app: App, payload: object): Promise<number> => {
    const response = await app.inject({ method: 'POST', url: '/skill-profiles', payload });
    expect(response.statusCode).toBe(201);
    return response.json<{ id: number }>().id;
  };

  const mapGoal = (app: App, id: number | string, query = '') =>
    app.inject({ method: 'GET', url: `/skill-profiles/${String(id)}/goal-mapping${query}` });

  // One breaker per service, as createService builds it: the requests of an app share it.
  const withAgent =
    (llm: FakeLlm) =>
    (services: AppServices): AppServices => ({
      ...services,
      goalMappingAgent: { llm, breaker: createCircuitBreaker(AGENT_SETTINGS) },
    });

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  describe('GET /skill-profiles/:id/goal-mapping', () => {
    it('maps the goal of the persona to the 11 ai-engineer-rag targets', async () => {
      // Arrange
      const app = await build();
      const id = await createProfile(app, profileWithGoal('role', 'AI engineer building RAG apps'));

      // Act
      const response = await mapGoal(app, id);

      // Assert
      expect(response.statusCode).toBe(200);
      expect(response.json<GoalMappingAnswer>()).toEqual({
        templateId: 'ai-engineer-rag',
        targets: AI_ENGINEER_RAG_TARGETS,
        rationale: null,
        source: 'fallback',
        fallbackReason: 'no_key',
      });
    });

    it.each([
      ['stack', 'TypeScript full stack developer', 'fullstack-typescript'],
      ['role', 'DevOps engineer with Kubernetes and Terraform', 'devops-cloud'],
      ['role', 'Data analyst with SQL and Tableau', 'data-analyst'],
      ['role', 'Backend Python developer', 'backend-python'],
    ] as const)('maps the %s goal "%s" to %s', async (type, text, templateId) => {
      const app = await build();
      const id = await createProfile(app, profileWithGoal(type, text));

      const mapping = (await mapGoal(app, id)).json<GoalMappingAnswer>();

      expect(mapping.templateId).toBe(templateId);
    });

    it('answers no template and no targets for a goal no keyword matches', async () => {
      const app = await build();
      const id = await createProfile(app, profileWithGoal('role', 'Pastry chef'));

      const response = await mapGoal(app, id);

      expect(response.statusCode).toBe(200);
      expect(response.json<GoalMappingAnswer>()).toEqual({
        templateId: null,
        targets: [],
        rationale: null,
        source: 'fallback',
        fallbackReason: 'no_key',
      });
    });

    it('answers not_requested, not no_key, for ?agent=off when no agent is configured', async () => {
      const app = await build();
      const id = await createProfile(app, profileWithGoal('role', 'AI engineer building RAG apps'));

      const response = await mapGoal(app, id, '?agent=off');

      expect(response.statusCode).toBe(200);
      expect(response.json<GoalMappingAnswer>()).toEqual({
        templateId: 'ai-engineer-rag',
        targets: AI_ENGINEER_RAG_TARGETS,
        rationale: null,
        source: 'fallback',
        fallbackReason: 'not_requested',
      });
    });

    describe('with an LLM configured', () => {
      const RAG_GOAL_TEXT = 'AI engineer building RAG apps';
      const keywordAnswer = (fallbackReason: FallbackReason): GoalMappingAnswer => ({
        templateId: 'ai-engineer-rag',
        targets: AI_ENGINEER_RAG_TARGETS,
        rationale: null,
        source: 'fallback',
        fallbackReason,
      });

      const createRagProfile = (app: App) =>
        createProfile(app, profileWithGoal('role', RAG_GOAL_TEXT));

      it('answers with the mapping of the agent and its rationale, and no fallback reason', async () => {
        const llm = createFakeLlm({ mapping: FULLSTACK_TYPESCRIPT_MAPPING });
        const app = await build(withAgent(llm));

        const response = await mapGoal(app, await createRagProfile(app));

        expect(response.statusCode).toBe(200);
        expect(response.json<GoalMappingAnswer>()).toEqual({
          ...FULLSTACK_TYPESCRIPT_MAPPING,
          source: 'agent',
        });
        expect(response.json()).not.toHaveProperty('fallbackReason');
        expect(llm.goalTexts).toEqual([RAG_GOAL_TEXT]);
      });

      // Each reason has to get through the response schema, which names them all.
      it.each<readonly [FallbackReason, LlmFailure]>([
        ['timeout', 'timeout'],
        ['malformed', 'invalid-reply'],
        ['refusal', 'refusal'],
        ['unknown_id', 'unknown-skill'],
        ['unavailable', 'overloaded'],
      ])(
        'answers 200 from the keywords with the reason %s when the LLM fails with %s',
        async (reason, failure) => {
          const app = await build(withAgent(createFakeLlm({ failure })));

          const response = await mapGoal(app, await createRagProfile(app));

          expect(response.statusCode).toBe(200);
          expect(response.json<GoalMappingAnswer>()).toEqual(keywordAnswer(reason));
        },
      );

      it('answers from the keywords with the reason not_requested for ?agent=off, and never calls the LLM', async () => {
        const llm = createFakeLlm({ mapping: FULLSTACK_TYPESCRIPT_MAPPING });
        const app = await build(withAgent(llm));

        const response = await mapGoal(app, await createRagProfile(app), '?agent=off');

        expect(response.statusCode).toBe(200);
        expect(response.json<GoalMappingAnswer>()).toEqual(keywordAnswer('not_requested'));
        expect(llm.goalTexts).toEqual([]);
      });

      it.each(['?agent=on', '?agent=maybe', '?agent='])(
        'answers 400 for %s, since off is the only value',
        async (query) => {
          const llm = createFakeLlm({ mapping: FULLSTACK_TYPESCRIPT_MAPPING });
          const app = await build(withAgent(llm));

          const response = await mapGoal(app, await createRagProfile(app), query);

          expect(response.statusCode).toBe(400);
          expect(response.json<ErrorBody>().code).toBe('invalid-request');
          expect(response.json<ErrorBody>().issues?.[0]).toMatch(/^querystring\/agent/);
          expect(llm.goalTexts).toEqual([]);
        },
      );

      it('answers 200 from the keywords with the reason unavailable when the LLM port throws', async () => {
        const llm = createFakeLlm({ throws: new Error('the port is broken') });
        const app = await build(withAgent(llm));

        const response = await mapGoal(app, await createRagProfile(app));

        expect(response.statusCode).toBe(200);
        expect(response.json<GoalMappingAnswer>()).toEqual(keywordAnswer('unavailable'));
      });

      it('skips the LLM after three failures in a row, for the requests of the whole service', async () => {
        const llm = createFakeLlm({ failure: 'timeout' });
        const app = await build(withAgent(llm));
        const id = await createRagProfile(app);
        for (let request = 0; request < 3; request += 1) await mapGoal(app, id);

        const response = await mapGoal(app, id);

        expect(response.statusCode).toBe(200);
        expect(response.json<GoalMappingAnswer>()).toEqual(keywordAnswer('circuit_open'));
        expect(llm.goalTexts).toHaveLength(3);
      });

      it('logs the call through the request logger, so the line carries the request id', async () => {
        const { lines, stream } = createLineCapture();
        const llm = createFakeLlm({ failure: 'timeout' });
        const app = await build(withAgent(llm), { logger: { level: 'info', stream } });
        const id = await createRagProfile(app);

        await mapGoal(app, id);

        // Assert: Fastify numbers requests from req-1, and the profile was the first one.
        expect(lines).toContainEqual(
          expect.objectContaining({
            msg: 'goal mapped by keywords after the agent failed',
            outcome: 'timeout',
            reqId: 'req-2',
          }),
        );
      });
    });

    it('answers 404 for a profile that was never stored', async () => {
      const app = await build();

      const response = await mapGoal(app, UNUSED_PROFILE_ID);

      expect(response.statusCode).toBe(404);
      expect(response.json<ErrorBody>()).toEqual({
        code: 'skill-profile-not-found',
        message: `Skill profile ${String(UNUSED_PROFILE_ID)} not found`,
      });
    });

    it.each(['abc', '0', '007'])('answers 400 for the profile id %s', async (id) => {
      const app = await build();

      const response = await mapGoal(app, id);

      expect(response.statusCode).toBe(400);
      expect(response.json<ErrorBody>().issues?.[0]).toMatch(/^params\/id/);
    });
  });

  describe('the examples of the 200 response in /docs', () => {
    // The examples as /docs serves them, each parsed by the response schema, so an example the API
    // would never send fails here.
    const examplesOf = async (app: App) => {
      const spec = (await app.inject({ method: 'GET', url: '/docs/json' })).json<Spec>();
      const examples = responseExamples(spec, GOAL_MAPPING_PATH, '200').map((example) =>
        goalMappingResponseSchema.parse(example),
      );
      return { spec, examples };
    };

    it('show an answer of the agent and an answer of the keyword fallback', async () => {
      const { examples } = await examplesOf(await build());

      expect(examples.map(({ source }) => source)).toEqual(
        expect.arrayContaining(['agent', 'fallback']),
      );
    });

    it('show the fallback reasons no_key and timeout', async () => {
      const { examples } = await examplesOf(await build());

      const reasons = examples.flatMap((example) =>
        example.source === 'fallback' ? [example.fallbackReason] : [],
      );
      expect(reasons).toEqual(expect.arrayContaining(['no_key', 'timeout']));
    });

    it('show the fallback reason not_requested, for a request with ?agent=off', async () => {
      const { examples } = await examplesOf(await build());

      const reasons = examples.flatMap((example) =>
        example.source === 'fallback' ? [example.fallbackReason] : [],
      );
      expect(reasons).toContain('not_requested');
    });

    // The persona of the /skill-profiles example is the one the examples describe. Each fallback
    // example is the keyword answer for that persona, with a reason of its own, so none can go
    // stale when the templates change.
    it('show, for every fallback, the live keyword answer for the example profile', async () => {
      const app = await build();
      const { spec, examples } = await examplesOf(app);
      const id = await createProfile(app, exampleBody(spec, '/skill-profiles'));
      const live = (await mapGoal(app, id)).json<GoalMappingAnswer>();

      const fallbackExamples = examples.filter(({ source }) => source === 'fallback');

      expect(fallbackExamples).not.toHaveLength(0);
      // The live route has no key here, so its reason is no_key: an example differs from it only in
      // the reason it shows.
      for (const example of fallbackExamples) {
        expect({ ...example, fallbackReason: 'no_key' }).toEqual(live);
      }
    });

    it('show an answer of the agent that the validator of its replies accepts', async () => {
      const { examples } = await examplesOf(await build());

      const agentExample = examples.find(({ source }) => source === 'agent');

      const reply = {
        templateId: agentExample?.templateId,
        rationale: agentExample?.rationale,
        targets: agentExample?.targets,
      };
      expect(validateGoalMappingReply(reply, templates, skillGraph)).toMatchObject({ ok: true });
    });
  });

  // What a client does with the goal text: ask for the targets of the stored goal, then plan the
  // path from them. The path route never sees the agent, so what the agent changes is the targets.
  describe('the path planned from the mapped goal, with the agent off and on', () => {
    const PATH_INPUTS = { profileSkills: PERSONA_SKILLS, excludedSkillIds: [] };

    const mapThenPlan = async (app: App) => {
      const id = await createProfile(app, profileWithGoal('role', 'AI engineer building RAG apps'));
      const mapping = (await mapGoal(app, id)).json<GoalMappingAnswer>();
      const response = await postLearningPath(app, id, {
        targets: mapping.targets,
        excludedSkillIds: PATH_INPUTS.excludedSkillIds,
      });
      return { mapping, response, path: response.json<LearningPath>() };
    };

    const expectValidPath = (path: LearningPath): void => {
      expect(path.steps.length).toBeGreaterThan(0);
      expect(findDuplicateSkillIds(path)).toEqual([]);
      expect(findPrerequisiteViolations(path, PATH_INPUTS, skillGraph)).toEqual([]);
    };

    it('is valid with the agent off, from the keyword targets', async () => {
      const { mapping, response, path } = await mapThenPlan(await build());

      expect(mapping).toMatchObject({ source: 'fallback', fallbackReason: 'no_key' });
      expect(response.statusCode).toBe(200);
      expectValidPath(path);
    });

    it('is valid with the agent on, from the targets the agent chose', async () => {
      const llm = createFakeLlm({ mapping: FULLSTACK_TYPESCRIPT_MAPPING });

      const { mapping, response, path } = await mapThenPlan(await build(withAgent(llm)));

      expect(mapping).toMatchObject({ source: 'agent', templateId: 'fullstack-typescript' });
      expect(response.statusCode).toBe(200);
      expectValidPath(path);
    });

    it('differs from the path with the agent off, because the agent chose other targets', async () => {
      const off = await mapThenPlan(await build());
      const llm = createFakeLlm({ mapping: FULLSTACK_TYPESCRIPT_MAPPING });

      const on = await mapThenPlan(await build(withAgent(llm)));

      expect(on.path).not.toEqual(off.path);
    });

    it('equals the path with the agent off when the agent fails', async () => {
      const off = await mapThenPlan(await build());
      const llm = createFakeLlm({ failure: 'refusal' });

      const failing = await mapThenPlan(await build(withAgent(llm)));

      expect(failing.mapping).toMatchObject({ source: 'fallback', fallbackReason: 'refusal' });
      expect(failing.path).toEqual(off.path);
    });
  });
});
