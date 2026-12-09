// Why the keyword matcher answered a goal mapping instead of the agent (docs/agent.md section 4).
// The list lives in the domain so the HTTP schema, which imports only Zod and domain files (D9),
// can name every reason.
export const FALLBACK_REASONS = [
  'no_key',
  'timeout',
  'malformed',
  'refusal',
  'unknown_id',
  'unavailable',
  'circuit_open',
  'not_requested',
] as const;

export type FallbackReason = (typeof FALLBACK_REASONS)[number];
