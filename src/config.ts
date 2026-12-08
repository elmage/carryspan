import { existsSync } from 'node:fs';
import { z } from 'zod';

export const DEFAULT_DB_PATH = 'carryspan.db';

const DEFAULT_PORT = 3000;
const MAX_PORT = 65_535;
const DEFAULT_HOST = '127.0.0.1';
const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
// The one value of ALLOW_FAULTS that turns fault injection on (docs/agent.md section 8).
const FAULTS_ON_VALUE = '1';

// The fixed values of the LLM layer (docs/agent.md section 3). They are not environment
// variables: only the key decides whether the agent runs.
const AGENT_MODEL = 'claude-haiku-5-5';
const AGENT_EFFORT = 'low';
// A reply is about 300 tokens, but Haiku 5.5 thinks by default and thinking counts against the cap.
const AGENT_MAX_TOKENS = 2048;
// Per attempt, the body included. The call sits inside a GET request, so it is short.
const AGENT_TIMEOUT_MILLISECONDS = 8_000;
// The adapter's own retries; the SDK's are off (docs/agent.md section 3).
const AGENT_MAX_RETRIES = 1;
// After this many failures of the API in a row, the agent is skipped for the pause below.
const AGENT_CIRCUIT_FAILURE_THRESHOLD = 3;
const AGENT_CIRCUIT_OPEN_MILLISECONDS = 60_000;

export type LogLevel = (typeof LOG_LEVELS)[number];

export type AgentEffort = 'low' | 'medium' | 'high';

export interface AgentSettings {
  readonly apiKey: string;
  readonly model: string;
  readonly effort: AgentEffort;
  readonly maxTokens: number;
  readonly timeoutMilliseconds: number;
  readonly maxRetries: number;
  readonly circuitFailureThreshold: number;
  readonly circuitOpenMilliseconds: number;
}

export interface Config {
  readonly port: number;
  readonly host: string;
  readonly dbPath: string;
  readonly logLevel: LogLevel;
  // null when there is no API key: the agent is off and the deterministic core answers alone.
  readonly agent: AgentSettings | null;
  // True only when ALLOW_FAULTS is 1, trimmed: a request may then ask the agent to simulate a
  // failure.
  readonly allowFaults: boolean;
}

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(MAX_PORT).default(DEFAULT_PORT),
  HOST: z.string().min(1).default(DEFAULT_HOST),
  DB_PATH: z.string().min(1).default(DEFAULT_DB_PATH),
  LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
  // Trimmed, because a key pasted into a shell or an env file easily carries a newline. Empty
  // means the agent is off.
  ANTHROPIC_API_KEY: z.string().trim().default(''),
  // A string and not a boolean: only the value 1 (trimmed, like the key) switches faults on, so
  // "true" or "yes" in a production environment cannot enable a header that makes the agent fail
  // on request.
  ALLOW_FAULTS: z.string().trim().default('0'),
});

export class ConfigError extends Error {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(`Invalid configuration: ${issues.join('; ')}`);
    this.name = 'ConfigError';
    this.issues = issues;
  }
}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    throw new ConfigError(
      result.error.issues.map((issue) => `${issue.path.map(String).join('.')}: ${issue.message}`),
    );
  }

  const { PORT, HOST, DB_PATH, LOG_LEVEL, ANTHROPIC_API_KEY, ALLOW_FAULTS } = result.data;
  return {
    port: PORT,
    host: HOST,
    dbPath: DB_PATH,
    logLevel: LOG_LEVEL,
    agent: agentSettingsFor(ANTHROPIC_API_KEY),
    allowFaults: ALLOW_FAULTS === FAULTS_ON_VALUE,
  };
}

function agentSettingsFor(apiKey: string): AgentSettings | null {
  if (apiKey === '') return null;
  return {
    apiKey,
    model: AGENT_MODEL,
    effort: AGENT_EFFORT,
    maxTokens: AGENT_MAX_TOKENS,
    timeoutMilliseconds: AGENT_TIMEOUT_MILLISECONDS,
    maxRetries: AGENT_MAX_RETRIES,
    circuitFailureThreshold: AGENT_CIRCUIT_FAILURE_THRESHOLD,
    circuitOpenMilliseconds: AGENT_CIRCUIT_OPEN_MILLISECONDS,
  };
}

// Variables that are already set win. drizzle-kit does not read .env itself, so its
// config calls this to see the same DB_PATH as the dev server.
export function loadEnvFileIfPresent(path = '.env'): void {
  if (existsSync(path)) process.loadEnvFile(path);
}
