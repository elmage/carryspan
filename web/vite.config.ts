import { fileURLToPath } from 'node:url';

import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig, loadEnv } from 'vite';

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const WEB_DEV_PORT = 5173;
// Same default as DEFAULT_PORT in src/config.ts, which is not exported to the UI build.
const DEFAULT_API_PORT = '3000';
// Unprefixed API routes: add an entry here when a new route needs the browser (decision D6).
const PROXIED_API_PATHS = ['/health', '/skill-profiles', '/agent'];

export default defineConfig(({ mode }) => {
  // Same PORT the API reads, so the proxy follows a non-default port from .env. The path is
  // absolute because loadEnv resolves relative paths against the current directory, not web/.
  // An empty PORT= in .env must fall back too, or the proxy target would have no port.
  const configuredPort = loadEnv(mode, REPO_ROOT, 'PORT').PORT;
  const apiPort =
    configuredPort === undefined || configuredPort === '' ? DEFAULT_API_PORT : configuredPort;
  const apiTarget = `http://127.0.0.1:${apiPort}`;

  return {
    plugins: [svelte()],
    server: {
      port: WEB_DEV_PORT,
      strictPort: true,
      proxy: Object.fromEntries(PROXIED_API_PATHS.map((path) => [path, apiTarget])),
    },
    // Must match DEFAULT_WEB_ROOT in src/http/web.ts, where Fastify serves the build from.
    build: { outDir: 'dist', emptyOutDir: true },
  };
});
