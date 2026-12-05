import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

const healthResponseSchema = z.object({ status: z.literal('ok') });

export const healthRoutes: FastifyPluginCallbackZod = (app, _options, done) => {
  app.get(
    '/health',
    {
      schema: {
        summary: 'Liveness check',
        tags: ['system'],
        response: { 200: healthResponseSchema },
      },
    },
    () => ({ status: 'ok' as const }),
  );
  done();
};
