import { expect } from 'vitest';

import type { PathDiff } from '../../src/domain/path-diff.ts';
import type { PathProgress } from '../../src/domain/path-progress.ts';
import type { App } from '../../src/http/app.ts';
import { PERSONA_SKILLS } from './persona-skill-graph.ts';

// What POST /skill-profiles/:id/path-versions answers: the version as it stands, and the diff
// from the version before it (null for version 1).
export interface ReplanBody {
  readonly path: PathProgress;
  readonly diff: PathDiff | null;
}

const PERSONA_PROFILE = {
  skills: PERSONA_SKILLS,
  goal: { type: 'role', text: 'AI engineer building RAG apps' },
  dailyMinutes: 60,
};

export async function createPersonaProfile(
  app: App,
  payload: object = PERSONA_PROFILE,
): Promise<number> {
  const response = await app.inject({ method: 'POST', url: '/skill-profiles', payload });
  expect(response.statusCode).toBe(201);
  return response.json<{ id: number }>().id;
}

export function getSkillProfile(app: App, profileId: number | string) {
  return app.inject({ method: 'GET', url: `/skill-profiles/${String(profileId)}` });
}

export function getGoalMapping(
  app: App,
  profileId: number | string,
  headers: Readonly<Record<string, string>> = {},
) {
  return app.inject({
    method: 'GET',
    url: `/skill-profiles/${String(profileId)}/goal-mapping`,
    headers,
  });
}

export function postGapAnalysis(app: App, profileId: number | string, payload: object) {
  return app.inject({
    method: 'POST',
    url: `/skill-profiles/${String(profileId)}/gap-analysis`,
    payload,
  });
}

export function postLearningPath(app: App, profileId: number | string, payload: object) {
  return app.inject({
    method: 'POST',
    url: `/skill-profiles/${String(profileId)}/learning-path`,
    payload,
  });
}

export function postReplan(app: App, profileId: number | string, payload: object) {
  return app.inject({
    method: 'POST',
    url: `/skill-profiles/${String(profileId)}/path-versions`,
    payload,
  });
}

export function getPathVersion(app: App, profileId: number | string, version: number | string) {
  return app.inject({
    method: 'GET',
    url: `/skill-profiles/${String(profileId)}/path-versions/${String(version)}`,
  });
}

export function getProgress(app: App, profileId: number | string) {
  return app.inject({ method: 'GET', url: `/skill-profiles/${String(profileId)}/progress` });
}

export function postStepDone(app: App, profileId: number | string, skillId: number | string) {
  return app.inject({
    method: 'POST',
    url: `/skill-profiles/${String(profileId)}/progress/steps/${String(skillId)}/done`,
  });
}
