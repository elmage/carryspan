import { describe, expect, it } from 'vitest';

import {
  InvalidJsonLineError,
  sanitizeJsonl,
  sanitizeLine,
  type SanitizedLine,
  type SanitizeOptions,
} from '../../scripts/sanitize-logs.ts';

const KNOWN_ACCOUNT_UUID = '3f2a9c1e-7b44-4d0a-9e61-0c5d8a1b2f37';
const UNRELATED_UUID = 'a1b2c3d4-e5f6-4789-8abc-def012345678';
const BLANK_UUID = '00000000-0000-0000-0000-000000000000';

const options: SanitizeOptions = { username: 'alice', knownUuids: [KNOWN_ACCOUNT_UUID] };

// Built from pieces so that no fixture looks like a real secret to a scanner.
const anthropicKey = `sk-ant-api03-${'Ab1Cd2Ef3Gh4'.repeat(3)}`;
const githubToken = `ghp_${'a1B2'.repeat(9)}`;
const hex32 = 'deadbeef'.repeat(4);
const hex40 = 'cafe1234'.repeat(5);
const base64Secret = ['Zm9vYmFyQmF6', 'UXV4MTIzNDU2', 'Nzg5MEFiQ2Rf', 'ZkdoSWo='].join('');
const oauthBetaFlag = ['oauth', '2025', '04', '20'].join('-');

function sanitize(line: string): SanitizedLine {
  return sanitizeLine(line, options);
}

describe('sanitizeLine home directory', () => {
  it('replaces the home path and the dash-encoded project folder form', () => {
    const { line, counts } = sanitize(
      '{"cwd":"/Users/alice/work/app","dir":"-Users-alice-work-app"}',
    );

    expect(line).toBe('{"cwd":"/home/user/work/app","dir":"-home-user-work-app"}');
    expect(counts.home).toBe(2);
  });

  it('leaves a longer name that merely starts with the username', () => {
    const { line, counts } = sanitize('{"cwd":"/Users/alicia/work"}');

    expect(line).toBe('{"cwd":"/Users/alicia/work"}');
    expect(counts.home).toBe(0);
  });

  it('leaves a longer dash-encoded name that merely starts with the username', () => {
    const original = '{"dir":"-Users-alicia-work"}';

    expect(sanitize(original).line).toBe(original);
  });

  it('matches a username with regex characters literally', () => {
    const dottedOptions: SanitizeOptions = { username: 'a.b', knownUuids: [] };

    expect(sanitizeLine('{"cwd":"/Users/a.b/x"}', dottedOptions).line).toBe(
      '{"cwd":"/home/user/x"}',
    );
    expect(sanitizeLine('{"cwd":"/Users/axb/x"}', dottedOptions).line).toBe(
      '{"cwd":"/Users/axb/x"}',
    );
  });
});

describe('sanitizeLine email addresses', () => {
  it('replaces any email-shaped string', () => {
    const { line, counts } = sanitize('{"text":"write to bob.smith+x@corp.example.org today"}');

    expect(line).toBe('{"text":"write to user@example.com today"}');
    expect(counts.email).toBe(1);
  });

  it('keeps a JSON escape that sits right before the address', () => {
    const { line } = sanitize('{"text":"a\\nbob@corp.example.org"}');

    expect(line).toBe('{"text":"a\\nuser@example.com"}');
  });

  it('leaves package versions and scoped package names alone', () => {
    const original = '{"text":"@anthropic-ai/sdk pnpm@10.1.0"}';

    expect(sanitize(original).line).toBe(original);
  });
});

describe('sanitizeLine tokens and secrets', () => {
  it('replaces Anthropic keys and GitHub tokens', () => {
    const { line, counts } = sanitize(`{"a":"${anthropicKey}","b":"${githubToken}"}`);

    expect(line).toBe('{"a":"[REDACTED]","b":"[REDACTED]"}');
    expect(counts.token).toBe(2);
  });

  it('replaces long hex strings and counts them apart from tokens', () => {
    const { line, counts } = sanitize(`{"a":"${hex32}","b":"${hex40}"}`);

    expect(line).toBe('{"a":"[REDACTED]","b":"[REDACTED]"}');
    expect(counts.hex).toBe(2);
    expect(counts.token).toBe(0);
  });

  it('replaces a long base64 secret', () => {
    const { line, counts } = sanitize(`{"a":"${base64Secret}"}`);

    expect(line).toBe('{"a":"[REDACTED]"}');
    expect(counts.base64).toBe(1);
  });

  it('replaces a base64 secret together with its two padding characters', () => {
    const { line } = sanitize(`{"a":"${base64Secret.slice(0, -1)}=="}`);

    expect(line).toBe('{"a":"[REDACTED]"}');
  });

  it('leaves a long mixed-case string whose entropy is too low to be a secret', () => {
    const original = `{"a":"${'Xy1'.repeat(15)}"}`;

    expect(sanitize(original).line).toBe(original);
  });

  it('leaves long paths, kebab-case names and tool ids alone', () => {
    const original =
      '{"a":"src/agent/failure-handling/very-long-descriptive-module-name.ts","b":"toolu_01ER9fg6Nt2LZTEarepm7QxG"}';

    expect(sanitize(original).line).toBe(original);
  });

  it('does not split a secret that follows a JSON escape', () => {
    const { line } = sanitize(`{"a":"x\\b${hex32}"}`);

    expect(line).toBe('{"a":"x\\b[REDACTED]"}');
  });
});

describe('sanitizeLine account and organization UUIDs', () => {
  it('replaces a known UUID wherever it appears, in any case', () => {
    const { line, counts } = sanitize(
      `{"a":"${KNOWN_ACCOUNT_UUID}","b":"${KNOWN_ACCOUNT_UUID.toUpperCase()}"}`,
    );

    expect(line).toBe(`{"a":"${BLANK_UUID}","b":"${BLANK_UUID}"}`);
    expect(counts.uuid).toBe(2);
  });

  it('replaces a UUID that follows an account or organization key, even inside escaped JSON', () => {
    const { line, counts } = sanitize(
      `{"text":"{\\"organizationUuid\\":\\"${UNRELATED_UUID}\\",\\"account_id\\": \\"${UNRELATED_UUID}\\"}"}`,
    );

    expect(line).toBe(
      `{"text":"{\\"organizationUuid\\":\\"${BLANK_UUID}\\",\\"account_id\\": \\"${BLANK_UUID}\\"}"}`,
    );
    expect(counts.uuid).toBe(2);
  });

  it('replaces the UUID in an organizations URL path', () => {
    const { line } = sanitize(
      `{"url":"https://example.test/v1/organizations/${UNRELATED_UUID}/x"}`,
    );

    expect(line).toBe(`{"url":"https://example.test/v1/organizations/${BLANK_UUID}/x"}`);
  });

  it('still replaces context-based UUIDs when no account ids are known', () => {
    const noKnownIds: SanitizeOptions = { username: 'alice', knownUuids: [] };
    const { line } = sanitizeLine(
      `{"accountUuid":"${UNRELATED_UUID}","other":"${KNOWN_ACCOUNT_UUID}"}`,
      noKnownIds,
    );

    expect(line).toBe(`{"accountUuid":"${BLANK_UUID}","other":"${KNOWN_ACCOUNT_UUID}"}`);
  });

  it('leaves a UUID with no account or organization context', () => {
    const original = `{"sessionId":"${UNRELATED_UUID}"}`;

    expect(sanitize(original).line).toBe(original);
  });
});

describe('sanitizeLine values that secret scanners flag', () => {
  it('replaces the value of a turnAttributionKey field', () => {
    const { line, counts } = sanitize(`{"turnAttributionKey":"${UNRELATED_UUID}","turnIndex":1}`);

    expect(line).toBe('{"turnAttributionKey":"[REDACTED]","turnIndex":1}');
    expect(counts.attribution).toBe(1);
  });

  it('replaces the oauth beta flag name and keeps the rest of the betas list', () => {
    const { line, counts } = sanitize(
      `{"betas":["claude-code-20250219","${oauthBetaFlag}","interleaved-thinking-2025-05-14"]}`,
    );

    expect(line).toBe(
      '{"betas":["claude-code-20250219","[REDACTED]","interleaved-thinking-2025-05-14"]}',
    );
    expect(counts.betaFlag).toBe(1);
  });
});

describe('sanitizeLine with nothing to replace', () => {
  it('returns the line byte for byte with zero counts', () => {
    const original = '{"text":"caf\\u00e9 \\"quoted\\" \\\\ plain","n":1.50}';
    const { line, counts } = sanitize(original);

    expect(line).toBe(original);
    expect(Object.values(counts).every((count) => count === 0)).toBe(true);
  });
});

describe('sanitizeJsonl', () => {
  it('keeps every line valid JSON and counts lines and replacements', () => {
    const input = [
      `{"cwd":"/Users/alice/x","mail":"bob@corp.example.org"}`,
      '',
      `{"key":"${anthropicKey}","text":"line1\\nline2"}`,
    ].join('\n');

    const { text, lineCount, counts } = sanitizeJsonl(input, options);

    const outputLines = text.split('\n');
    expect(outputLines).toHaveLength(3);
    expect(outputLines[1]).toBe('');
    expect(outputLines.filter(Boolean).map((line): unknown => JSON.parse(line))).toHaveLength(2);
    expect(lineCount).toBe(2);
    expect(counts).toMatchObject({ home: 1, email: 1, token: 1 });
  });

  it('throws when an input line is not valid JSON, naming the line number', () => {
    expect(() => sanitizeJsonl('{"a":1}\nnot json', options)).toThrow(
      expect.objectContaining({
        constructor: InvalidJsonLineError,
        lineNumber: 2,
        stage: 'input',
      }) as Error,
    );
  });
});
