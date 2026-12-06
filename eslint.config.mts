import eslint from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import svelte from 'eslint-plugin-svelte';
import tseslint from 'typescript-eslint';

// AGENTS.md: named exports only. Tool config files must default-export, so they are exempt.
const NO_DEFAULT_EXPORTS = {
  restrictDefaultExports: {
    direct: true,
    named: true,
    defaultFrom: true,
    namedFrom: true,
    namespaceFrom: true,
  },
};

const SDK_BOUNDARY = {
  group: ['@anthropic-ai/sdk', '@anthropic-ai/sdk/**'],
  message: 'Only src/agent may import the Anthropic SDK (AGENTS.md).',
};
const DOMAIN_BOUNDARY = {
  group: ['**/agent', '**/agent/**', '**/db', '**/db/**', '**/http', '**/http/**'],
  message: 'src/domain is pure: no imports from agent, db or http (AGENTS.md).',
};
const DOMAIN_IO_BOUNDARY = {
  group: [
    'node:fs',
    'node:fs/**',
    'fs',
    'fs/**',
    'node:net',
    'net',
    'node:http',
    'node:https',
    'https',
    'node:http2',
    'http2',
    'node:child_process',
    'child_process',
    'node:dgram',
    'dgram',
    'node:dns',
    'dns',
    'node:tls',
    'tls',
    'fastify',
    'fastify-*',
    '@fastify/**',
    'drizzle-orm',
    'drizzle-orm/**',
    'drizzle-kit',
    'better-sqlite3',
  ],
  message: 'src/domain has no I/O: no file system, network or database libraries (AGENTS.md).',
};

export default defineConfig(
  globalIgnores([
    'node_modules/',
    'dist/',
    'web/dist/',
    'coverage/',
    '.claude/',
    '.worklog/',
    'data/',
    'docs/',
    'src/db/migrations/',
  ]),
  eslint.configs.recommended,
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,
  svelte.configs.recommended,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: { 'no-restricted-exports': ['error', NO_DEFAULT_EXPORTS] },
  },
  {
    files: ['**/*.config.{ts,mts}'],
    rules: { 'no-restricted-exports': 'off' },
  },
  {
    files: ['**/*.{ts,mts,cts,svelte}'],
    ignores: ['src/agent/**'],
    rules: { 'no-restricted-imports': ['error', { patterns: [SDK_BOUNDARY] }] },
  },
  {
    files: ['src/domain/**/*.{ts,mts,cts}'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [SDK_BOUNDARY, DOMAIN_BOUNDARY, DOMAIN_IO_BOUNDARY] },
      ],
    },
  },
  {
    // The Svelte parser hands <script lang="ts"> to typescript-eslint, so the type-checked
    // rules above apply to components too.
    files: ['**/*.svelte'],
    languageOptions: {
      parserOptions: { parser: tseslint.parser, extraFileExtensions: ['.svelte'] },
    },
  },
);
