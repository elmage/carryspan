import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';

export const DEFAULT_WEB_ROOT = fileURLToPath(new URL('../../web/dist/', import.meta.url));

// Sent with built UI files only, so API responses and Swagger UI (which sets its own policy)
// are untouched. default-src 'self' is enough because the Vite build emits external scripts
// and styles and no inline code.
const UI_RESPONSE_HEADERS = {
  'content-security-policy':
    "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
} as const;

// wildcard: false adds one route per built file, which keeps the UI off a catch-all path.
// Build output is hidden from the OpenAPI spec by @fastify/static's default schemaHide.
// Registration order is decided in registerApp.
export async function registerWebUi(app: FastifyInstance, root: string): Promise<void> {
  if (!existsSync(root)) {
    app.log.warn(`web UI not found at ${root}; serving the API only (run pnpm build)`);
    return;
  }
  await app.register(fastifyStatic, {
    root,
    wildcard: false,
    setHeaders: (reply) => {
      reply.headers(UI_RESPONSE_HEADERS);
    },
  });
}
