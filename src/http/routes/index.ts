import type { App, AppServices } from '../app.ts';
import { gapAnalysisRoutes } from './gap-analysis.ts';
import { healthRoutes } from './health.ts';
import { skillProfileRoutes } from './skill-profiles.ts';

export async function registerRoutes(app: App, services: AppServices): Promise<void> {
  await app.register(healthRoutes);
  await app.register(skillProfileRoutes(services));
  await app.register(gapAnalysisRoutes(services));
}
