import { loadConfig } from './config.ts';
import { createService } from './create-service.ts';
import { describeStartupError } from './describe-startup-error.ts';
import type { App } from './http/app.ts';
import { DOCS_ROUTE_PREFIX } from './http/docs.ts';

const SHUTDOWN_SIGNALS = ['SIGINT', 'SIGTERM'] as const;

function closeOnSignal(app: App): void {
  for (const signal of SHUTDOWN_SIGNALS) {
    process.once(signal, () => {
      app.close().catch((error: unknown) => {
        app.log.error({ err: error }, 'shutdown failed');
        process.exitCode = 1;
      });
    });
  }
}

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const app = await createService(config);
  closeOnSignal(app);

  await app.listen({ port: config.port, host: config.host });
  app.log.info(`API docs at http://${config.host}:${String(config.port)}${DOCS_ROUTE_PREFIX}`);
}

main().catch((error: unknown) => {
  // The logger may not exist yet (config errors), so report on stderr.
  process.stderr.write(`${describeStartupError(error)}\n`);
  process.exitCode = 1;
});
