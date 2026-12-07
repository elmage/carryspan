import type { LearningPath } from '../../src/domain/learning-path.ts';
import { NO_LEVEL } from '../../src/domain/levels.ts';
import type { SkillGraph } from '../../src/domain/skill-graph.ts';
import type { SkillProfile } from '../../src/domain/skill-profile.ts';
import type { SkillId } from '../../src/domain/skill.ts';

export interface PathInputs {
  readonly profileSkills: SkillProfile['skills'];
  readonly excludedSkillIds: readonly SkillId[];
}

export function findDuplicateSkillIds(path: LearningPath): SkillId[] {
  return [...Map.groupBy(path.steps, ({ skillId }) => skillId)]
    .filter(([, group]) => group.length > 1)
    .map(([skillId]) => skillId);
}

// The rule a path must keep (docs/domain.md section 8): for every overlay edge of a step that the
// profile does not already meet and the user did not exclude, the prerequisite is a step too,
// earlier in the path, and it ends at the level the edge asks for. Each break is one line.
export function findPrerequisiteViolations(
  path: LearningPath,
  inputs: PathInputs,
  graph: SkillGraph,
): string[] {
  const stepsBySkillId = new Map(path.steps.map((step) => [step.skillId, step]));
  const profileLevels = new Map(inputs.profileSkills.map(({ skillId, level }) => [skillId, level]));
  const excludedSkillIds = new Set(inputs.excludedSkillIds);
  return path.steps.flatMap((step) =>
    graph
      .getPrerequisites(step.skillId)
      .filter(
        ({ skillId, minimumLevel }) =>
          (profileLevels.get(skillId) ?? NO_LEVEL) < minimumLevel && !excludedSkillIds.has(skillId),
      )
      .filter(({ skillId, minimumLevel }) => {
        const prerequisiteStep = stepsBySkillId.get(skillId);
        return (
          prerequisiteStep === undefined ||
          prerequisiteStep.position >= step.position ||
          prerequisiteStep.toLevel < minimumLevel
        );
      })
      .map(
        ({ skillId, minimumLevel }) =>
          `skill ${String(step.skillId)} at position ${String(step.position)} needs skill ` +
          `${String(skillId)} at level ${String(minimumLevel)} before it`,
      ),
  );
}
