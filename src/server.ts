import { loadConfig } from './config.ts';
import { type App, buildApp } from './http/app.ts';
import { DOCS_ROUTE_PREFIX } from './http/docs.ts';
import { DEFAULT_WEB_ROOT } from './http/web.ts';
import { loadSkillGraph } from './load-skill-graph.ts';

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
  // A broken data file throws here, so the service never listens with an unsound graph.
  const skillGraph = loadSkillGraph();
  const app = await buildApp({ logger: { level: config.logLevel }, webRoot: DEFAULT_WEB_ROOT });
  closeOnSignal(app);
  app.log.info(`skill graph loaded: ${String(skillGraph.skills.length)} skills`);

  await app.listen({ port: config.port, host: config.host });
  app.log.info(`API docs at http://${config.host}:${String(config.port)}${DOCS_ROUTE_PREFIX}`);
}

main().catch((error: unknown) => {
  // The logger may not exist yet (config errors), so report on stderr.
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
