import { ESLint } from 'eslint';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

// Typed linting builds a TypeScript program on first use, which is slow.
vi.setConfig({ testTimeout: 30_000 });

type Case = readonly [name: string, path: string, code: string];

// The paths do not exist on disk: they only decide which lint rules apply.
const FLAGGED: readonly Case[] = [
  ['domain importing agent', 'src/domain/__probe__.ts', "import '../agent/planner.ts';"],
  ['domain importing db', 'src/domain/__probe__.ts', "import '../db/client.ts';"],
  ['domain importing http', 'src/domain/__probe__.ts', "import '../http/app.ts';"],
  ['domain importing the SDK', 'src/domain/__probe__.ts', "import '@anthropic-ai/sdk';"],
  [
    'domain importing an SDK subpath',
    'src/domain/__probe__.ts',
    "import '@anthropic-ai/sdk/resources';",
  ],
  ['nested domain importing db', 'src/domain/__probe__/nested.ts', "import '../../db/client.ts';"],
  ['domain re-exporting from db', 'src/domain/__probe__.ts', "export * from '../db/client.ts';"],
  ['http importing the SDK', 'src/http/__probe__.ts', "import '@anthropic-ai/sdk';"],
  ['db importing the SDK', 'src/db/__probe__.ts', "import '@anthropic-ai/sdk';"],
  ['a test importing the SDK', 'tests/agent/__probe__.test.ts', "import '@anthropic-ai/sdk';"],
  ['domain importing node:fs', 'src/domain/__probe__.ts', "import 'node:fs';"],
  ['domain importing a node:fs subpath', 'src/domain/__probe__.ts', "import 'node:fs/promises';"],
  ['domain importing an fs subpath', 'src/domain/__probe__.ts', "import 'fs/promises';"],
  ['domain importing node:http', 'src/domain/__probe__.ts', "import 'node:http';"],
  ['domain importing node:net', 'src/domain/__probe__.ts', "import 'node:net';"],
  ['domain importing fs without the prefix', 'src/domain/__probe__.ts', "import 'fs';"],
  [
    'domain importing node:child_process',
    'src/domain/__probe__.ts',
    "import 'node:child_process';",
  ],
  ['domain importing fastify', 'src/domain/__probe__.ts', "import 'fastify';"],
  [
    'domain importing a fastify-* package',
    'src/domain/__probe__.ts',
    "import 'fastify-type-provider-zod';",
  ],
  ['domain importing a @fastify package', 'src/domain/__probe__.ts', "import '@fastify/swagger';"],
  ['domain importing drizzle-orm', 'src/domain/__probe__.ts', "import 'drizzle-orm';"],
  [
    'domain importing a drizzle-orm subpath',
    'src/domain/__probe__.ts',
    "import 'drizzle-orm/better-sqlite3';",
  ],
  ['domain importing better-sqlite3', 'src/domain/__probe__.ts', "import 'better-sqlite3';"],
];

const ALLOWED: readonly Case[] = [
  ['agent importing the SDK', 'src/agent/__probe__.ts', "import '@anthropic-ai/sdk';"],
  ['agent importing domain', 'src/agent/__probe__.ts', "import '../domain/gap.ts';"],
  ['domain importing domain', 'src/domain/__probe__.ts', "import './order.ts';"],
  ['domain importing zod', 'src/domain/__probe__.ts', "import { z } from 'zod';"],
  ['http importing db', 'src/http/__probe__.ts', "import '../db/client.ts';"],
  ['http importing fastify', 'src/http/__probe__.ts', "import 'fastify';"],
  ['domain importing node:path', 'src/domain/__probe__.ts', "import 'node:path';"],
  ['domain importing node:assert', 'src/domain/__probe__.ts', "import 'node:assert';"],
];

const ROOT = join(import.meta.dirname, '../..');
const PROBE_PATHS = [...new Set([...FLAGGED, ...ALLOWED].map(([, path]) => path))];

const eslint = new ESLint({
  cwd: ROOT,
  overrideConfig: {
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: PROBE_PATHS,
          defaultProject: 'tsconfig.json',
          maximumDefaultProjectFileMatchCount_THIS_WILL_SLOW_DOWN_LINTING: PROBE_PATHS.length,
        },
      },
    },
  },
});

async function restrictedImports(path: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: join(ROOT, path) });
  const messages = result?.messages ?? [];

  // A parse failure would make every "allowed" case pass for the wrong reason.
  const fatal = messages.filter((message) => message.fatal === true);
  if (fatal.length > 0) {
    throw new Error(
      `could not lint ${path}: ${fatal.map((message) => message.message).join('; ')}`,
    );
  }

  return messages
    .filter((message) => message.ruleId === 'no-restricted-imports')
    .map((message) => message.message);
}

describe('architecture import rules', () => {
  it.each(FLAGGED)('flags %s', async (_name, path, code) => {
    await expect(restrictedImports(path, code)).resolves.not.toEqual([]);
  });

  it.each(ALLOWED)('allows %s', async (_name, path, code) => {
    await expect(restrictedImports(path, code)).resolves.toEqual([]);
  });
});
