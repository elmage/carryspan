import type { LightMyRequestResponse } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { GoalMappingAnswer } from '../../src/agent/map-goal.ts';
import type { GapAnalysis, GoalSkills } from '../../src/domain/gap-analysis.ts';
import type { LearningPath, PathVersion } from '../../src/domain/learning-path.ts';
import type { PathProgress } from '../../src/domain/path-progress.ts';
import type { PlanWarning } from '../../src/domain/plan-warning.ts';
import type { StoredSkillProfile } from '../../src/domain/skill-profile.ts';
import type { App } from '../../src/http/app.ts';
import { buildTestApp } from '../support/build-test-app.ts';
import {
  type ReplanBody,
  createPersonaProfile,
  getGoalMapping,
  getPathVersion,
  getProgress,
  getSkillProfile,
  postGapAnalysis,
  postLearningPath,
  postReplan,
  postStepDone,
} from '../support/path-api.ts';
import {
  AI,
  AI_ENGINEERING,
  AI_ENGINEER_RAG_TARGETS,
  CLAUDE_CODE,
  DOCKER,
  EXAMPLE_3_GOAL,
  LANGCHAIN,
  OPENAI_API,
  PERSONA_SKILLS,
  POSTGRESQL,
  PROMPT_ENGINEERING,
  PYTHON,
  RAG,
  REDIS,
  REST_API,
} from '../support/persona-skill-graph.ts';

// Example 1 of docs/domain.md section 10.
const EXAMPLE_1_ORDER = [
  AI,
  OPENAI_API,
  PYTHON,
  PROMPT_ENGINEERING,
  POSTGRESQL,
  DOCKER,
  LANGCHAIN,
  AI_ENGINEERING,
  CLAUDE_CODE,
  RAG,
];
const EXAMPLE_1_HOURS = 302;

// Section 10 has no worked example for the edited goal after two steps are done; this order
// follows from sections 5 and 8. Python is the only step that unlocks another (AI Engineering),
// and the rest go by hours, AI Engineering now 20 h because its sibling OpenAI API is at 2.
const EDITED_GOAL_ORDER = [PYTHON, POSTGRESQL, REDIS, AI_ENGINEERING, LANGCHAIN, CLAUDE_CODE, RAG];

const skillIdsOf = (steps: readonly { readonly skillId: number }[]): number[] =>
  steps.map(({ skillId }) => skillId);

const codesOf = (warnings: readonly PlanWarning[]): string[] => warnings.map(({ code }) => code);

// The status is checked before the body is read, so a failed call reports its status instead
// of an undefined field further on.
function expectStatus(
  response: LightMyRequestResponse,
  statusCode: number,
): LightMyRequestResponse {
  expect(response.statusCode).toBe(statusCode);
  return response;
}

async function skillProfileStep(app: App): Promise<number> {
  const id = await createPersonaProfile(app);

  const profile = expectStatus(await getSkillProfile(app, id), 200).json<StoredSkillProfile>();

  expect(profile.goal).toEqual({ type: 'role', text: 'AI engineer building RAG apps' });
  // Skills come back ascending by skill id (section 4), not in the order they were posted.
  expect(profile.skills).toEqual(
    PERSONA_SKILLS.toSorted((first, second) => first.skillId - second.skillId),
  );
  return id;
}

// Returns the goal as the API mapped it, so the later steps plan from its suggestion.
async function gapAnalysisStep(app: App, id: number): Promise<GoalSkills> {
  const mapping = expectStatus(await getGoalMapping(app, id), 200).json<GoalMappingAnswer>();
  // With no API key the keyword matcher answers, and the response says so.
  expect(mapping).toEqual({
    templateId: 'ai-engineer-rag',
    targets: AI_ENGINEER_RAG_TARGETS,
    rationale: null,
    source: 'fallback',
    fallbackReason: 'no_key',
  });
  const mapped: GoalSkills = { targets: mapping.targets, excludedSkillIds: [] };

  const gap = expectStatus(await postGapAnalysis(app, id, mapped), 200).json<GapAnalysis>();
  // Gap steps come ascending by skill id (section 7); the learning path puts them in order.
  expect(skillIdsOf(gap.steps)).toEqual(
    EXAMPLE_1_ORDER.toSorted((first, second) => first - second),
  );
  expect(gap.alreadyMet).toEqual([REST_API]);
  expect(codesOf(gap.warnings)).toEqual(['family-not-known', 'large-plan']);

  // The user edits the mapped goal as in example 3 of section 10.
  const editedGap = expectStatus(
    await postGapAnalysis(app, id, EXAMPLE_3_GOAL),
    200,
  ).json<GapAnalysis>();
  expect(codesOf(editedGap.warnings)).toEqual(['excluded-prerequisite', 'family-not-known']);
  expect(editedGap.warnings).toContainEqual({
    code: 'excluded-prerequisite',
    severity: 'warning',
    skillIds: [RAG, PROMPT_ENGINEERING],
  });
  return mapped;
}

// Returns version 1 as stored, so the replan can show that its history is kept.
async function learningPathStep(app: App, id: number, goal: GoalSkills): Promise<PathVersion> {
  const preview = expectStatus(await postLearningPath(app, id, goal), 200).json<LearningPath>();
  expect(skillIdsOf(preview.steps)).toEqual(EXAMPLE_1_ORDER);
  expect(preview.totalHours).toBe(EXAMPLE_1_HOURS);

  const { path, diff } = expectStatus(await postReplan(app, id, goal), 201).json<ReplanBody>();

  expect(diff).toBeNull();
  expect(path).toMatchObject({ version: 1, nextStep: AI, remainingHours: EXAMPLE_1_HOURS });
  const version1 = expectStatus(await getPathVersion(app, id, 1), 200).json<PathVersion>();
  expect(version1).toEqual({ ...preview, version: 1 });
  return version1;
}

// Nothing is replanned until the goal is posted again, so the progress stays on version 1.
async function progressCheckStep(app: App, id: number): Promise<void> {
  const afterAi = expectStatus(await postStepDone(app, id, AI), 200).json<PathProgress>();
  expect(afterAi.nextStep).toBe(OPENAI_API);

  const afterOpenAiApi = expectStatus(
    await postStepDone(app, id, OPENAI_API),
    200,
  ).json<PathProgress>();

  expect(afterOpenAiApi).toMatchObject({ version: 1, nextStep: PYTHON, remainingHours: 270 });
  const progress = expectStatus(await getProgress(app, id), 200).json<PathProgress>();
  expect(progress).toEqual(afterOpenAiApi);
}

async function replanStep(app: App, id: number, version1: PathVersion): Promise<void> {
  const { path, diff } = expectStatus(
    await postReplan(app, id, EXAMPLE_3_GOAL),
    201,
  ).json<ReplanBody>();

  expect(path).toMatchObject({ version: 2, totalHours: 210, nextStep: PYTHON });
  expect(skillIdsOf(path.steps)).toEqual(EDITED_GOAL_ORDER);
  expect(codesOf(path.warnings)).toEqual(['excluded-prerequisite', 'family-not-known']);
  expect(diff).toMatchObject({
    added: [{ skillId: REDIS }],
    removed: [
      { step: { skillId: PROMPT_ENGINEERING }, reason: 'excluded' },
      { step: { skillId: DOCKER }, reason: 'excluded' },
    ],
    completed: [{ skillId: AI }, { skillId: OPENAI_API }],
    changed: [
      {
        skillId: AI_ENGINEERING,
        before: { fromLevel: 0, toLevel: 2, hours: 24 },
        after: { fromLevel: 0, toLevel: 2, hours: 20 },
      },
    ],
    moved: [
      { skillId: AI_ENGINEERING, fromPosition: 8, toPosition: 4 },
      { skillId: LANGCHAIN, fromPosition: 7, toPosition: 5 },
    ],
    remainingHoursBefore: 270,
    remainingHoursAfter: 210,
    nextStepBefore: PYTHON,
    nextStepAfter: PYTHON,
  });
  const version1AfterReplan = expectStatus(
    await getPathVersion(app, id, 1),
    200,
  ).json<PathVersion>();
  expect(version1AfterReplan).toEqual(version1);
}

describe('walkthrough', () => {
  const apps: App[] = [];

  // Whatever key the developer's shell exports, the walkthrough must run on the fallbacks alone.
  beforeEach(() => {
    vi.stubEnv('ANTHROPIC_API_KEY', undefined);
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  it('runs the four capabilities in order for the demo persona with no API key', async () => {
    const app = await buildTestApp();
    apps.push(app);

    const id = await skillProfileStep(app);
    const mappedGoal = await gapAnalysisStep(app, id);
    const version1 = await learningPathStep(app, id, mappedGoal);
    await progressCheckStep(app, id);
    await replanStep(app, id, version1);
  });
});
