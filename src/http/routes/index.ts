import type { App } from '../app.ts';
import { healthRoutes } from './health.ts';

export async function registerRoutes(app: App): Promise<void> {
  await app.register(healthRoutes);
}
