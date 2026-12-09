import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';

import type { AppServices } from '../app.ts';
import { agentStatusResponseSchema } from '../schemas/agent-status.ts';

export function agentStatusRoutes({
  goalMappingAgent,
  allowFaults,
}: AppServices): FastifyPluginCallbackZod {
  return (app, _options, done) => {
    app.get(
      '/agent/status',
      {
        schema: {
          summary: 'Say whether the agent is on and whether faults may be simulated',
          tags: ['system'],
          response: { 200: agentStatusResponseSchema },
        },
      },
      // Reads the configuration the service was built with and never calls the model, so a page
      // can ask on every load without cost.
      () => ({ agentEnabled: goalMappingAgent !== null, faultsAllowed: allowFaults }),
    );
    done();
  };
}
