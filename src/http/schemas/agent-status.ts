import { z } from 'zod';

// Imports only zod, like the other schema files, so the UI can parse what the route serves (D9).
export const agentStatusResponseSchema = z
  .object({
    agentEnabled: z.boolean().meta({
      description:
        'True when an API key is set, so goal mapping may ask the model. False: the keyword ' +
        'matcher answers every goal with the reason no_key.',
    }),
    faultsAllowed: z.boolean().meta({
      description:
        'True only when the service runs with ALLOW_FAULTS=1: a goal mapping request may then ' +
        'ask the agent to fail on purpose. It is a demo switch and is off by default, and the ' +
        'docs name the request header only on a service where it is on.',
    }),
  })
  .meta({
    description:
      'What the agent can do in this service, so a client can offer the switches that work. ' +
      'It reads the configuration only and never calls the model.',
  });

export type AgentStatusResponseBody = z.infer<typeof agentStatusResponseSchema>;
