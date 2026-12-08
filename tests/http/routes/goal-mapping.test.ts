import { afterEach, describe, expect, it } from 'vitest';

import { createCircuitBreaker } from '../../../src/agent/circuit-breaker.ts';
import type { LlmFailure } from '../../../src/agent/llm-port.ts';
import type { GoalMappingAnswer } from '../../../src/agent/map-goal.ts';
import type { FallbackReason } from '../../../src/domain/fallback-reasons.ts';
import type { SkillProfile } from '../../../src/domain/skill-profile.ts';
import type { App, AppServices, ServerOptions } from '../../../src/http/app.ts';
import { AGENT_SETTINGS, FULLSTACK_TYPESCRIPT_MAPPING } from '../../support/agent-fixtures.ts';
import { buildTestApp } from '../../support/build-test-app.ts';
import type { ErrorBody } from '../../support/error-body.ts';
import { type FakeLlm, createFakeLlm } from '../../support/fake-llm.ts';
import { AI_ENGINEER_RAG_TARGETS, PERSONA_SKILLS } from '../../support/persona-skill-graph.ts';
import { createLineCapture } from '../../support/recording-log.ts';

const UNUSED_PROFILE_ID = 4_242;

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

  const mapGoal = (app: App, id: number | string) =>
    app.inject({ method: 'GET', url: `/skill-profiles/${String(id)}/goal-mapping` });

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

    describe('with an LLM configured', () => {
      const RAG_GOAL_TEXT = 'AI engineer building RAG apps';
      const keywordAnswer = (fallbackReason: FallbackReason): GoalMappingAnswer => ({
        templateId: 'ai-engineer-rag',
        targets: AI_ENGINEER_RAG_TARGETS,
        rationale: null,
        source: 'fallback',
        fallbackReason,
      });

      // One breaker per service, as createService builds it: the requests of an app share it.
      const withAgent =
        (llm: FakeLlm) =>
        (services: AppServices): AppServices => ({
          ...services,
          goalMappingAgent: { llm, breaker: createCircuitBreaker(AGENT_SETTINGS) },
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
});
