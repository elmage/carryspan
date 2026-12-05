import eslint from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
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

export default defineConfig(
  globalIgnores([
    'node_modules/',
    'dist/',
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
    files: ['**/*.{ts,mts,cts}'],
    ignores: ['src/agent/**'],
    rules: { 'no-restricted-imports': ['error', { patterns: [SDK_BOUNDARY] }] },
  },
  {
    files: ['src/domain/**/*.{ts,mts,cts}'],
    rules: { 'no-restricted-imports': ['error', { patterns: [SDK_BOUNDARY, DOMAIN_BOUNDARY] }] },
  },
);
