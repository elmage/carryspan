import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { join } from 'node:path';

import { z } from 'zod';

// Turns raw Claude Code session logs (agent-logs-raw/*.jsonl) into logs that are safe to submit
// (agent-logs/*.jsonl). Run it with `node scripts/sanitize-logs.ts`. It prints counts only, never
// the values it replaced.

const REPLACEMENT_CATEGORIES = [
  'home',
  'email',
  'token',
  'hex',
  'base64',
  'uuid',
  'attribution',
  'betaFlag',
] as const;

export type ReplacementCategory = (typeof REPLACEMENT_CATEGORIES)[number];

export type ReplacementCounts = Record<ReplacementCategory, number>;

export interface SanitizeOptions {
  username: string;
  knownUuids: readonly string[];
}

export interface SanitizedLine {
  line: string;
  counts: ReplacementCounts;
}

export interface SanitizedJsonl {
  text: string;
  lineCount: number;
  counts: ReplacementCounts;
}

interface Rule {
  category: ReplacementCategory;
  pattern: RegExp;
  // Returns undefined to keep the match, for candidates that turn out not to be secrets.
  replace: (match: string, ...groups: string[]) => string | undefined;
}

const RAW_DIRECTORY = 'agent-logs-raw';
const SANITIZED_DIRECTORY = 'agent-logs';
const REDACTED = '[REDACTED]';
const REPLACEMENT_HOME = '/home/user';
const REPLACEMENT_EMAIL = 'user@example.com';
const BLANK_UUID = '00000000-0000-0000-0000-000000000000';
const MINIMUM_HEX_LENGTH = 32;
const MINIMUM_BASE64_LENGTH = 40;
// Random base64 sits near 5 bits per character; paths and identifiers with digits sit below 4.
const MINIMUM_BASE64_ENTROPY_BITS = 4.2;

const UUID_PATTERN_SOURCE =
  '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';

const NO_REPLACEMENTS: ReplacementCounts = {
  home: 0,
  email: 0,
  token: 0,
  hex: 0,
  base64: 0,
  uuid: 0,
  attribution: 0,
  betaFlag: 0,
};

// A JSON escape (\n, \", é) is kept as its own piece so that a secret or an address is
// matched without the letter of a preceding escape sticking to it, as in "\nbob@host".
const JSON_ESCAPE = /(\\(?:u[0-9a-fA-F]{4}|[\s\S]))/;

const accountFileSchema = z.object({
  oauthAccount: z.object({
    accountUuid: z.string().optional(),
    organizationUuid: z.string().optional(),
  }),
});

function escapeRegExp(text: string): string {
  return text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

function shannonEntropyBits(text: string): number {
  const frequencies = new Map<string, number>();
  for (const character of text) {
    frequencies.set(character, (frequencies.get(character) ?? 0) + 1);
  }
  let entropy = 0;
  for (const frequency of frequencies.values()) {
    const probability = frequency / text.length;
    entropy -= probability * Math.log2(probability);
  }
  return entropy;
}

function looksLikeBase64Secret(candidate: string): boolean {
  return (
    /[A-Z]/.test(candidate) &&
    /[a-z]/.test(candidate) &&
    /\d/.test(candidate) &&
    shannonEntropyBits(candidate) >= MINIMUM_BASE64_ENTROPY_BITS
  );
}

function buildLineRules(knownUuids: readonly string[]): Rule[] {
  const rules: Rule[] = [
    {
      category: 'uuid',
      // Tolerates the backslashes of JSON that is itself stored inside a JSON string.
      pattern: new RegExp(
        String.raw`((?:account|organization|org)[A-Za-z_]*\\*"\s*:\s*\\*")${UUID_PATTERN_SOURCE}`,
        'gi',
      ),
      replace: (_match, keyPrefix) => `${keyPrefix}${BLANK_UUID}`,
    },
    {
      category: 'uuid',
      pattern: new RegExp(`((?:organizations|accounts|orgs)/)${UUID_PATTERN_SOURCE}`, 'gi'),
      replace: (_match, pathPrefix) => `${pathPrefix}${BLANK_UUID}`,
    },
    {
      // A random per-turn id, not a credential, but secret scanners flag it as an API key.
      category: 'attribution',
      pattern: /(turnAttributionKey\\*"\s*:\s*\\*")[^"\\]+/g,
      replace: (_match, keyPrefix) => `${keyPrefix}${REDACTED}`,
    },
  ];
  if (knownUuids.length > 0) {
    rules.push({
      category: 'uuid',
      pattern: new RegExp(knownUuids.map(escapeRegExp).join('|'), 'gi'),
      replace: () => BLANK_UUID,
    });
  }
  return rules;
}

function buildSegmentRules(username: string): Rule[] {
  const escapedUsername = escapeRegExp(username);
  return [
    {
      category: 'home',
      pattern: new RegExp(`/Users/${escapedUsername}(?![A-Za-z0-9_.])`, 'g'),
      replace: () => REPLACEMENT_HOME,
    },
    {
      // Claude names a project folder after its path, with every slash turned into a dash.
      category: 'home',
      pattern: new RegExp(`-Users-${escapedUsername}(?![A-Za-z0-9_.])`, 'g'),
      replace: () => REPLACEMENT_HOME.replaceAll('/', '-'),
    },
    {
      // Scanners read this public beta flag name as the keyword of an API key and flag the next
      // string in the betas list.
      category: 'betaFlag',
      pattern: /oauth-2025-04-20/g,
      replace: () => REDACTED,
    },
    {
      category: 'email',
      pattern: /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g,
      replace: () => REPLACEMENT_EMAIL,
    },
    {
      category: 'token',
      pattern: /sk-ant-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}/g,
      replace: () => REDACTED,
    },
    {
      category: 'hex',
      pattern: new RegExp(
        `(?<![A-Za-z0-9])[0-9a-fA-F]{${String(MINIMUM_HEX_LENGTH)},}(?![A-Za-z0-9])`,
        'g',
      ),
      replace: () => REDACTED,
    },
    {
      category: 'base64',
      pattern: new RegExp(
        `(?<![A-Za-z0-9+/_=-])[A-Za-z0-9+/_-]{${String(MINIMUM_BASE64_LENGTH)},}={0,2}(?![A-Za-z0-9+/_=-])`,
        'g',
      ),
      replace: (match) => (looksLikeBase64Secret(match) ? REDACTED : undefined),
    },
  ];
}

interface CompiledRules {
  lineRules: Rule[];
  segmentRules: Rule[];
}

const compiledRulesByOptions = new WeakMap<SanitizeOptions, CompiledRules>();

function compiledRulesFor(options: SanitizeOptions): CompiledRules {
  const cached = compiledRulesByOptions.get(options);
  if (cached) {
    return cached;
  }
  const compiled = {
    lineRules: buildLineRules(options.knownUuids),
    segmentRules: buildSegmentRules(options.username),
  };
  compiledRulesByOptions.set(options, compiled);
  return compiled;
}

function addCounts(first: ReplacementCounts, second: ReplacementCounts): ReplacementCounts {
  return REPLACEMENT_CATEGORIES.reduce(
    (sum, category) => ({ ...sum, [category]: first[category] + second[category] }),
    NO_REPLACEMENTS,
  );
}

function applyRules(text: string, rules: readonly Rule[]): SanitizedLine {
  let counts = NO_REPLACEMENTS;
  let result = text;
  for (const rule of rules) {
    let replacements = 0;
    result = result.replace(rule.pattern, (match: string, ...groups: string[]) => {
      const replacement = rule.replace(match, ...groups);
      if (replacement === undefined) {
        return match;
      }
      replacements += 1;
      return replacement;
    });
    counts = addCounts(counts, { ...NO_REPLACEMENTS, [rule.category]: replacements });
  }
  return { line: result, counts };
}

export function sanitizeLine(line: string, options: SanitizeOptions): SanitizedLine {
  const { lineRules, segmentRules } = compiledRulesFor(options);
  const afterLineRules = applyRules(line, lineRules);
  let counts = afterLineRules.counts;
  const pieces = afterLineRules.line.split(JSON_ESCAPE).map((piece, index) => {
    const isEscape = index % 2 === 1;
    if (isEscape) {
      return piece;
    }
    const sanitized = applyRules(piece, segmentRules);
    counts = addCounts(counts, sanitized.counts);
    return sanitized.line;
  });
  return { line: pieces.join(''), counts };
}

export class InvalidJsonLineError extends Error {
  // The message names the line only: the line itself may hold what we are removing.
  readonly lineNumber: number;
  readonly stage: 'input' | 'output';

  constructor(lineNumber: number, stage: 'input' | 'output') {
    super(`line ${String(lineNumber)} is not valid JSON in the ${stage}`);
    this.name = 'InvalidJsonLineError';
    this.lineNumber = lineNumber;
    this.stage = stage;
  }
}

export class AccountIdsUnreadableError extends Error {
  // Without the account ids the known-UUID rule cannot run, which would weaken the redaction.
  constructor() {
    super('could not read the account ids from ~/.claude.json, so the logs would not be safe');
    this.name = 'AccountIdsUnreadableError';
  }
}

function assertValidJson(line: string, lineNumber: number, stage: 'input' | 'output'): void {
  try {
    JSON.parse(line);
  } catch {
    throw new InvalidJsonLineError(lineNumber, stage);
  }
}

export function sanitizeJsonl(text: string, options: SanitizeOptions): SanitizedJsonl {
  let counts = NO_REPLACEMENTS;
  let lineCount = 0;
  const outputLines = text.split('\n').map((line, index) => {
    if (line === '') {
      return line;
    }
    const lineNumber = index + 1;
    assertValidJson(line, lineNumber, 'input');
    const sanitized = sanitizeLine(line, options);
    assertValidJson(sanitized.line, lineNumber, 'output');
    counts = addCounts(counts, sanitized.counts);
    lineCount += 1;
    return sanitized.line;
  });
  return { text: outputLines.join('\n'), lineCount, counts };
}

function readKnownUuids(): string[] {
  try {
    const parsed = accountFileSchema.parse(
      JSON.parse(readFileSync(join(homedir(), '.claude.json'), 'utf8')),
    );
    const { accountUuid, organizationUuid } = parsed.oauthAccount;
    return [accountUuid, organizationUuid].filter(
      (value): value is string => value !== undefined && value !== '',
    );
  } catch {
    throw new AccountIdsUnreadableError();
  }
}

function formatCounts(counts: ReplacementCounts): string {
  return Object.entries(counts)
    .map(([category, count]) => `${category}=${String(count)}`)
    .join(' ');
}

function main(): void {
  const options: SanitizeOptions = { username: userInfo().username, knownUuids: readKnownUuids() };
  const fileNames = readdirSync(RAW_DIRECTORY)
    .filter((name) => name.endsWith('.jsonl'))
    .sort();

  // Sanitize every file before writing any, so a failure leaves no half-written output.
  const results = fileNames.map((fileName) => ({
    fileName,
    ...sanitizeJsonl(readFileSync(join(RAW_DIRECTORY, fileName), 'utf8'), options),
  }));

  mkdirSync(SANITIZED_DIRECTORY, { recursive: true });
  let totals = NO_REPLACEMENTS;
  for (const { fileName, text, lineCount, counts } of results) {
    writeFileSync(join(SANITIZED_DIRECTORY, fileName), text);
    totals = addCounts(totals, counts);
    process.stdout.write(`${fileName}: ${String(lineCount)} lines, ${formatCounts(counts)}\n`);
  }
  process.stdout.write(
    `total: ${String(fileNames.length)} files, known account ids found: ${String(options.knownUuids.length)}, ${formatCounts(totals)}\n`,
  );
}

if (import.meta.main) {
  main();
}
