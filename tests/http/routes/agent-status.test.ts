import { afterEach, describe, expect, it } from 'vitest';

import { createCircuitBreaker } from '../../../src/agent/circuit-breaker.ts';
import type { App, AppServices } from '../../../src/http/app.ts';
import { agentStatusResponseSchema } from '../../../src/http/schemas/agent-status.ts';
import { AGENT_SETTINGS, FULLSTACK_TYPESCRIPT_MAPPING } from '../../support/agent-fixtures.ts';
import { buildTestApp } from '../../support/build-test-app.ts';
import { createFakeLlm } from '../../support/fake-llm.ts';

describe('GET /agent/status', () => {
  const apps: App[] = [];

  const build = async (isAgentOn: boolean, allowFaults: boolean): Promise<App> => {
    const app = await buildTestApp({}, (services): AppServices => ({
      ...services,
      allowFaults,
      goalMappingAgent: isAgentOn
        ? {
            llm: createFakeLlm({ mapping: FULLSTACK_TYPESCRIPT_MAPPING }),
            breaker: createCircuitBreaker(AGENT_SETTINGS),
          }
        : null,
    }));
    apps.push(app);
    return app;
  };

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  it.each([
    [false, false],
    [true, false],
    [false, true],
    [true, true],
  ])('with the agent on: %s and faults allowed: %s, says so', async (isAgentOn, allowFaults) => {
    const app = await build(isAgentOn, allowFaults);

    const response = await app.inject({ method: 'GET', url: '/agent/status' });

    expect(response.statusCode).toBe(200);
    expect(response.json<unknown>()).toEqual({
      agentEnabled: isAgentOn,
      faultsAllowed: allowFaults,
    });
  });

  it('answers a body the schema accepts', async () => {
    const app = await build(true, true);

    const response = await app.inject({ method: 'GET', url: '/agent/status' });

    expect(agentStatusResponseSchema.safeParse(response.json<unknown>()).success).toBe(true);
  });
});
