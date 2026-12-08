import { describe, expect, it } from 'vitest';

import { InvalidGoalError, UnknownSkillError } from '../../src/domain/errors.ts';
import {
  type GapAnalysis,
  type GapStep,
  type GoalSkills,
  analyzeGap,
} from '../../src/domain/gap-analysis.ts';
import type { Level, LevelOrNone } from '../../src/domain/levels.ts';
import type { PlanWarning } from '../../src/domain/plan-warning.ts';
import type { SkillProfile } from '../../src/domain/skill-profile.ts';
import type { SkillId } from '../../src/domain/skill.ts';
import {
  AI,
  AI_ENGINEERING,
  AI_ENGINEER_RAG_TARGETS,
  CLAUDE_CODE,
  DEVOPS,
  DOCKER,
  KUBERNETES,
  LANGCHAIN,
  OPENAI_API,
  PERSONA_SKILLS,
  PERSONA_SKILL_GRAPH,
  PHP,
  POSTGRESQL,
  PROMPT_ENGINEERING,
  PYTHON,
  RAG,
  REDIS,
  REST_API,
  SQL,
} from '../support/persona-skill-graph.ts';

const UNKNOWN_SKILL_ID = 999_999;
const OTHER_UNKNOWN_SKILL_ID = 888_888;

type Profile = Pick<SkillProfile, 'skills'>;
type LevelEntry = readonly [SkillId, Level];

function profileOf(levels: readonly LevelEntry[]): Profile {
  return { skills: levels.map(([skillId, level]) => ({ skillId, level, yearsOfExperience: 1 })) };
}

function goalOf(
  targets: readonly LevelEntry[],
  excludedSkillIds: readonly SkillId[] = [],
): GoalSkills {
  return {
    targets: targets.map(([skillId, level]) => ({ skillId, level })),
    excludedSkillIds: [...excludedSkillIds],
  };
}

function analyze(profile: Profile, goal: GoalSkills): GapAnalysis {
  return analyzeGap(profile, goal, PERSONA_SKILL_GRAPH);
}

function goalStep(
  skillId: SkillId,
  fromLevel: LevelOrNone,
  toLevel: Level,
  hours: number,
  requiredBy: readonly SkillId[] = [],
): GapStep {
  return { skillId, fromLevel, toLevel, hours, origin: 'goal', requiredBy: [...requiredBy] };
}

function prerequisiteStep(
  skillId: SkillId,
  fromLevel: LevelOrNone,
  toLevel: Level,
  hours: number,
  requiredBy: readonly SkillId[],
): GapStep {
  return { ...goalStep(skillId, fromLevel, toLevel, hours, requiredBy), origin: 'prerequisite' };
}

// The section 7 table, written out here rather than imported, so the test pins it.
const CODES_WITH_WARNING_SEVERITY = new Set<PlanWarning['code']>([
  'excluded-prerequisite',
  'large-plan',
]);

function warning(code: PlanWarning['code'], skillIds: readonly SkillId[] = []): PlanWarning {
  const severity = CODES_WITH_WARNING_SEVERITY.has(code) ? 'warning' : 'info';
  return { code, severity, skillIds: [...skillIds] };
}

function totalHours({ steps }: GapAnalysis): number {
  return steps.reduce((sum, { hours }) => sum + hours, 0);
}

// Any write to a frozen object throws in an ES module, so a mutation cannot go unnoticed.
function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

describe('analyzeGap', () => {
  describe('steps and skills already met', () => {
    it('turns each target the profile lacks into a goal step from level 0, ascending by id', () => {
      // Arrange
      const goal = goalOf([
        [REDIS, 2],
        [DOCKER, 2],
      ]);

      // Act
      const analysis = analyze(profileOf([]), goal);

      // Assert
      expect(analysis.steps).toEqual([goalStep(DOCKER, 0, 2, 24), goalStep(REDIS, 0, 2, 24)]);
      expect(analysis.alreadyMet).toEqual([]);
    });

    it('starts a step at the level the profile already has', () => {
      const analysis = analyze(profileOf([[DOCKER, 1]]), goalOf([[DOCKER, 2]]));

      expect(analysis.steps).toEqual([goalStep(DOCKER, 1, 2, 16)]);
    });

    it('lists targets the profile already meets in alreadyMet, ascending, with no step', () => {
      const profile = profileOf([
        [REDIS, 3],
        [DOCKER, 2],
      ]);
      const goal = goalOf([
        [REDIS, 2],
        [DOCKER, 2],
      ]);

      const analysis = analyze(profile, goal);

      expect(analysis.steps).toEqual([]);
      expect(analysis.alreadyMet).toEqual([DOCKER, REDIS]);
    });
  });

  describe('prerequisites', () => {
    it('adds an unmet prerequisite as its own step, required by the kept skill', () => {
      const analysis = analyze(profileOf([]), goalOf([[KUBERNETES, 1]]));

      expect(analysis.steps).toEqual([
        prerequisiteStep(DOCKER, 0, 2, 24, [KUBERNETES]),
        goalStep(KUBERNETES, 0, 1, 8),
      ]);
    });

    it('adds nothing for a prerequisite the profile already meets', () => {
      const analysis = analyze(profileOf([[DOCKER, 2]]), goalOf([[KUBERNETES, 1]]));

      expect(analysis.steps).toEqual([goalStep(KUBERNETES, 0, 1, 8)]);
      expect(analysis.alreadyMet).toEqual([]);
    });

    it('does not expand a target the profile already meets', () => {
      const analysis = analyze(profileOf([[KUBERNETES, 2]]), goalOf([[KUBERNETES, 2]]));

      expect(analysis.steps).toEqual([]);
      expect(analysis.alreadyMet).toEqual([KUBERNETES]);
    });

    it('follows the prerequisites of a prerequisite', () => {
      const analysis = analyze(profileOf([]), goalOf([[RAG, 1]]));

      expect(analysis.steps).toEqual([
        prerequisiteStep(OPENAI_API, 0, 2, 24, [RAG]),
        prerequisiteStep(PROMPT_ENGINEERING, 0, 2, 24, [RAG]),
        goalStep(RAG, 0, 1, 8),
        prerequisiteStep(AI, 0, 1, 8, [PROMPT_ENGINEERING]),
      ]);
    });

    it('raises a target that a kept skill requires at a higher level', () => {
      const goal = goalOf([
        [DOCKER, 1],
        [KUBERNETES, 1],
      ]);

      const analysis = analyze(profileOf([]), goal);

      expect(analysis.steps).toEqual([
        goalStep(DOCKER, 0, 2, 24, [KUBERNETES]),
        goalStep(KUBERNETES, 0, 1, 8),
      ]);
    });

    // Prompt Engineering starts met, so the first pass does not expand it. RAG then raises it
    // to 2, and only a second pass finds that it needs AI.
    it('expands a met target once a raise puts it back in the gap', () => {
      const goal = goalOf([
        [PROMPT_ENGINEERING, 1],
        [RAG, 1],
      ]);

      const analysis = analyze(profileOf([[PROMPT_ENGINEERING, 1]]), goal);

      expect(analysis.steps).toEqual([
        prerequisiteStep(OPENAI_API, 0, 2, 24, [RAG]),
        goalStep(PROMPT_ENGINEERING, 1, 2, 16, [RAG]),
        goalStep(RAG, 0, 1, 8),
        prerequisiteStep(AI, 0, 1, 8, [PROMPT_ENGINEERING]),
      ]);
      expect(analysis.alreadyMet).toEqual([]);
    });
  });

  describe('exclusions', () => {
    it('drops an excluded target, with no warning when no kept skill requires it', () => {
      const goal = goalOf(
        [
          [DOCKER, 2],
          [REDIS, 2],
        ],
        [DOCKER],
      );

      const analysis = analyze(profileOf([]), goal);

      expect(analysis).toEqual({
        steps: [goalStep(REDIS, 0, 2, 24)],
        alreadyMet: [],
        warnings: [],
      });
    });

    it('keeps an excluded prerequisite out and warns that a kept skill needs it', () => {
      const analysis = analyze(profileOf([[DEVOPS, 1]]), goalOf([[KUBERNETES, 1]], [DOCKER]));

      expect(analysis).toEqual({
        steps: [goalStep(KUBERNETES, 0, 1, 8)],
        alreadyMet: [],
        warnings: [warning('excluded-prerequisite', [KUBERNETES, DOCKER])],
      });
    });

    it('does not warn about an excluded prerequisite the profile already meets', () => {
      const profile = profileOf([
        [DEVOPS, 1],
        [DOCKER, 2],
      ]);

      const analysis = analyze(profile, goalOf([[KUBERNETES, 1]], [DOCKER]));

      expect(analysis.warnings).toEqual([]);
    });

    it('does not expand an excluded skill, so its own prerequisites stay out', () => {
      const analysis = analyze(profileOf([]), goalOf([[RAG, 1]], [PROMPT_ENGINEERING]));

      expect(analysis.steps).toEqual([
        prerequisiteStep(OPENAI_API, 0, 2, 24, [RAG]),
        goalStep(RAG, 0, 1, 8),
      ]);
    });
  });

  describe('warnings', () => {
    it('notes each prerequisite the user did not target', () => {
      const analysis = analyze(profileOf([[DEVOPS, 1]]), goalOf([[KUBERNETES, 1]]));

      expect(analysis.warnings).toEqual([warning('prerequisite-added', [DOCKER])]);
    });

    it('notes a target raised above the level the user chose', () => {
      const goal = goalOf([
        [DOCKER, 1],
        [KUBERNETES, 1],
      ]);

      const analysis = analyze(profileOf([[DEVOPS, 1]]), goal);

      expect(analysis.warnings).toEqual([warning('target-raised', [DOCKER])]);
    });

    it.each([
      ['its parent is unknown and not in the gap', [], [[POSTGRESQL, 2]], [POSTGRESQL]],
      [
        'never when the parent is in the gap',
        [],
        [
          [SQL, 1],
          [POSTGRESQL, 1],
        ],
        [],
      ],
      ['never when the parent is known at level 1', [[SQL, 1]], [[POSTGRESQL, 2]], []],
      ['never for a root', [], [[REDIS, 2]], []],
    ] as const)(
      'notes a gap skill whose family is not known: %s',
      (_name, profileLevels, targets, flaggedSkillIds) => {
        const analysis = analyze(profileOf(profileLevels), goalOf(targets));

        expect(analysis.warnings).toEqual(
          flaggedSkillIds.map((skillId) => warning('family-not-known', [skillId])),
        );
      },
    );

    // 120 + 56 + 56 + 24 = 256 h. Known at level 2, SQL takes 25% off PostgreSQL: 18 h, so 250.
    const LARGE_PLAN_TARGETS: readonly LevelEntry[] = [
      [DOCKER, 4],
      [REDIS, 3],
      [PYTHON, 3],
      [POSTGRESQL, 2],
    ];

    it('warns when the plan is over 250 hours', () => {
      const analysis = analyze(profileOf([[SQL, 1]]), goalOf(LARGE_PLAN_TARGETS));

      expect(totalHours(analysis)).toBe(256);
      expect(analysis.warnings).toEqual([warning('large-plan')]);
    });

    it('does not warn at exactly 250 hours', () => {
      const analysis = analyze(profileOf([[SQL, 2]]), goalOf(LARGE_PLAN_TARGETS));

      expect(totalHours(analysis)).toBe(250);
      expect(analysis.warnings).toEqual([]);
    });

    it('says the goal is already met only when a target was met and nothing is left', () => {
      const met = analyze(profileOf([[DOCKER, 2]]), goalOf([[DOCKER, 2]]));
      const empty = analyze(profileOf([]), goalOf([]));

      expect(met.warnings).toEqual([warning('goal-already-met')]);
      expect(empty).toEqual({ steps: [], alreadyMet: [], warnings: [] });
    });

    it('sorts warnings by code, then by skill ids', () => {
      const goal = goalOf(
        [
          [KUBERNETES, 1],
          [POSTGRESQL, 2],
          [RAG, 1],
        ],
        [PROMPT_ENGINEERING, OPENAI_API],
      );

      const analysis = analyze(profileOf([]), goal);

      expect(analysis.warnings).toEqual([
        warning('excluded-prerequisite', [RAG, OPENAI_API]),
        warning('excluded-prerequisite', [RAG, PROMPT_ENGINEERING]),
        warning('family-not-known', [POSTGRESQL]),
        warning('family-not-known', [KUBERNETES]),
        warning('prerequisite-added', [DOCKER]),
      ]);
    });
  });

  describe('the worked examples of docs/domain.md section 10', () => {
    const persona = { skills: PERSONA_SKILLS };

    it('example 1: the first path is 302 hours, with REST API already met', () => {
      const analysis = analyze(persona, { targets: AI_ENGINEER_RAG_TARGETS, excludedSkillIds: [] });

      expect(analysis).toEqual({
        steps: [
          goalStep(DOCKER, 1, 2, 16),
          goalStep(POSTGRESQL, 1, 2, 14),
          goalStep(PYTHON, 0, 3, 56, [AI_ENGINEERING]),
          goalStep(OPENAI_API, 0, 2, 24, [LANGCHAIN, RAG]),
          goalStep(PROMPT_ENGINEERING, 0, 3, 56, [RAG]),
          goalStep(LANGCHAIN, 0, 2, 24),
          goalStep(RAG, 0, 3, 56),
          goalStep(AI, 0, 1, 8, [PROMPT_ENGINEERING]),
          goalStep(AI_ENGINEERING, 0, 2, 24),
          goalStep(CLAUDE_CODE, 0, 2, 24),
        ],
        alreadyMet: [REST_API],
        warnings: [warning('family-not-known', [POSTGRESQL]), warning('large-plan')],
      });
      expect(totalHours(analysis)).toBe(302);
    });

    it('remove Docker, add Redis: Docker leaves with no warning and Redis joins', () => {
      const goal = {
        targets: [...AI_ENGINEER_RAG_TARGETS, { skillId: REDIS, level: 2 } as const],
        excludedSkillIds: [DOCKER],
      };

      const analysis = analyze(persona, goal);

      expect(analysis).toEqual({
        steps: [
          goalStep(POSTGRESQL, 1, 2, 14),
          goalStep(REDIS, 1, 2, 16),
          goalStep(PYTHON, 0, 3, 56, [AI_ENGINEERING]),
          goalStep(OPENAI_API, 0, 2, 24, [LANGCHAIN, RAG]),
          goalStep(PROMPT_ENGINEERING, 0, 3, 56, [RAG]),
          goalStep(LANGCHAIN, 0, 2, 24),
          goalStep(RAG, 0, 3, 56),
          goalStep(AI, 0, 1, 8, [PROMPT_ENGINEERING]),
          goalStep(AI_ENGINEERING, 0, 2, 24),
          goalStep(CLAUDE_CODE, 0, 2, 24),
        ],
        alreadyMet: [REST_API],
        warnings: [warning('family-not-known', [POSTGRESQL]), warning('large-plan')],
      });
      expect(totalHours(analysis)).toBe(302);
    });

    it('example 3: also removing Prompt Engineering warns that RAG needs it', () => {
      const goal = {
        targets: [...AI_ENGINEER_RAG_TARGETS, { skillId: REDIS, level: 2 } as const],
        excludedSkillIds: [DOCKER, PROMPT_ENGINEERING],
      };

      const analysis = analyze(persona, goal);

      expect(analysis).toEqual({
        steps: [
          goalStep(POSTGRESQL, 1, 2, 14),
          goalStep(REDIS, 1, 2, 16),
          goalStep(PYTHON, 0, 3, 56, [AI_ENGINEERING]),
          goalStep(OPENAI_API, 0, 2, 24, [LANGCHAIN, RAG]),
          goalStep(LANGCHAIN, 0, 2, 24),
          goalStep(RAG, 0, 3, 56),
          goalStep(AI, 0, 1, 8),
          goalStep(AI_ENGINEERING, 0, 2, 24),
          goalStep(CLAUDE_CODE, 0, 2, 24),
        ],
        alreadyMet: [REST_API],
        warnings: [
          warning('excluded-prerequisite', [RAG, PROMPT_ENGINEERING]),
          warning('family-not-known', [POSTGRESQL]),
        ],
      });
      expect(totalHours(analysis)).toBe(246);
    });
  });

  describe('checking the goal against the graph', () => {
    it('throws UnknownSkillError for a target the graph does not have', () => {
      const run = () => analyze(profileOf([]), goalOf([[UNKNOWN_SKILL_ID, 1]]));

      expect(run).toThrow(UnknownSkillError);
      expect(run).toThrow(`Unknown target skill id: ${String(UNKNOWN_SKILL_ID)}`);
    });

    it('throws UnknownSkillError for an excluded skill the graph does not have', () => {
      const run = () => analyze(profileOf([]), goalOf([[DOCKER, 1]], [UNKNOWN_SKILL_ID]));

      expect(run).toThrow(`Unknown excluded skill id: ${String(UNKNOWN_SKILL_ID)}`);
    });

    it('throws InvalidGoalError naming every repeated id, targets first, each list ascending', () => {
      const goal = goalOf(
        [
          [REDIS, 1],
          [DOCKER, 1],
          [REDIS, 2],
          [DOCKER, 2],
        ],
        [PHP, PHP],
      );

      const run = () => analyze(profileOf([]), goal);

      expect(run).toThrow(InvalidGoalError);
      expect(run).toThrow(
        'Invalid goal: target skill 13 is listed more than once; ' +
          'target skill 19 is listed more than once; excluded skill 1 is listed more than once',
      );
    });

    it('reports an unknown id before a repeated one', () => {
      const goal = goalOf([
        [DOCKER, 1],
        [DOCKER, 2],
        [UNKNOWN_SKILL_ID, 1],
      ]);

      expect(() => analyze(profileOf([]), goal)).toThrow(UnknownSkillError);
    });

    it('reports an unknown target before an unknown excluded skill', () => {
      const goal = goalOf([[UNKNOWN_SKILL_ID, 1]], [OTHER_UNKNOWN_SKILL_ID]);

      expect(() => analyze(profileOf([]), goal)).toThrow(
        `Unknown target skill id: ${String(UNKNOWN_SKILL_ID)}`,
      );
    });

    it('reports an unknown excluded skill before a repeated target', () => {
      const goal = goalOf(
        [
          [DOCKER, 1],
          [DOCKER, 2],
        ],
        [UNKNOWN_SKILL_ID],
      );

      const run = () => analyze(profileOf([]), goal);

      expect(run).toThrow(UnknownSkillError);
      expect(run).toThrow(`Unknown excluded skill id: ${String(UNKNOWN_SKILL_ID)}`);
    });
  });

  describe('its inputs', () => {
    it('never writes to them: deeply frozen inputs give the full result and no TypeError', () => {
      const profile = deepFreeze(profileOf([[PROMPT_ENGINEERING, 1]]));
      const goal = deepFreeze(goalOf([[RAG, 1]], [DOCKER]));

      const analysis = analyze(profile, goal);

      expect(analysis.steps.map(({ skillId }) => skillId)).toEqual([
        OPENAI_API,
        PROMPT_ENGINEERING,
        RAG,
        AI,
      ]);
    });
  });
});
