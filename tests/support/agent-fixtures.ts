import type { LlmGoalMapping } from '../../src/agent/llm-port.ts';
import type { AgentSettings } from '../../src/config.ts';

// The values of src/config.ts, which tests/config.test.ts pins. The key is not a real one.
export const AGENT_SETTINGS: AgentSettings = {
  apiKey: 'not-a-real-key',
  model: 'claude-haiku-5-5',
  effort: 'low',
  maxTokens: 2048,
  timeoutMilliseconds: 8_000,
  maxRetries: 1,
  circuitFailureThreshold: 3,
  circuitOpenMilliseconds: 60_000,
};

// A valid mapping to a template that the keywords of the goals in the agent tests do not pick, so
// an answer that holds it came from the agent.
export const FULLSTACK_TYPESCRIPT_MAPPING: LlmGoalMapping = {
  templateId: 'fullstack-typescript',
  rationale: 'A full stack TypeScript role is the closest template.',
  targets: [
    { skillId: 26, level: 3 },
    { skillId: 9, level: 3 },
  ],
};
