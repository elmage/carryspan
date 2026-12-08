// The failures a request may ask the agent to simulate with the x-fault header, when ALLOW_FAULTS=1
// (docs/agent.md section 8). The list lives in the domain so the HTTP schema, which imports only
// Zod and domain files (D9), can name every value.
export const AGENT_FAULTS = ['timeout', 'malformed', 'refusal', 'unknown_skill', 'slow'] as const;

export type AgentFault = (typeof AGENT_FAULTS)[number];
