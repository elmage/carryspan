import { defineConfig } from 'drizzle-kit';

import { loadConfig, loadEnvFileIfPresent } from './src/config.ts';

loadEnvFileIfPresent();

export default defineConfig({
  dialect: 'sqlite',
  schema: './src/db/schema.ts',
  out: './src/db/migrations',
  dbCredentials: { url: loadConfig(process.env).dbPath },
});
