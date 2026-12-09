import type { App, AppServices } from '../app.ts';
import { agentStatusRoutes } from './agent-status.ts';
import { gapAnalysisRoutes } from './gap-analysis.ts';
import { goalMappingRoutes } from './goal-mapping.ts';
import { healthRoutes } from './health.ts';
import { learningPathRoutes } from './learning-path.ts';
import { pathVersionRoutes } from './path-versions.ts';
import { progressRoutes } from './progress.ts';
import { skillProfileRoutes } from './skill-profiles.ts';

export async function registerRoutes(app: App, services: AppServices): Promise<void> {
  await app.register(healthRoutes);
  await app.register(agentStatusRoutes(services));
  await app.register(skillProfileRoutes(services));
  await app.register(goalMappingRoutes(services));
  await app.register(gapAnalysisRoutes(services));
  await app.register(learningPathRoutes(services));
  await app.register(pathVersionRoutes(services));
  await app.register(progressRoutes(services));
}
