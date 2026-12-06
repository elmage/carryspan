import { UnknownSkillError } from './errors.ts';
import { parseOverlayFile } from './overlay-file.ts';
import type { Prerequisite, Skill, SkillId } from './skill.ts';
import { parseSkillsFile } from './skills-file.ts';

// Every lookup except hasSkill throws UnknownSkillError for an id that is not in the graph.
// Results are read-only and ascending by id, so they never depend on the order of the data
// files.
// Properties rather than methods, so a lookup can be passed around without its `this`.
export interface SkillGraph {
  readonly skills: readonly Skill[];
  readonly hasSkill: (skillId: SkillId) => boolean;
  readonly getSkill: (skillId: SkillId) => Skill;
  // null for a root. The parent is a category, never a prerequisite.
  readonly getParent: (skillId: SkillId) => Skill | null;
  readonly getChildren: (skillId: SkillId) => readonly Skill[];
  // Hard edges from the overlay only: what the skill needs, and at which level.
  readonly getPrerequisites: (skillId: SkillId) => readonly Prerequisite[];
}

// Validates both files and merges them into one graph. The skills file is checked first: the
// overlay can only be judged against skills that exist. Either file failing throws, so a
// graph that exists is a graph that is sound.
export function buildSkillGraph(skillsInput: unknown, overlayInput: unknown): SkillGraph {
  const skills = parseSkillsFile(skillsInput).toSorted((first, second) => first.id - second.id);
  const skillsById = new Map(skills.map((skill) => [skill.id, skill]));
  const prerequisitesBySkillId = parseOverlayFile(overlayInput, new Set(skillsById.keys()));
  // The skills are sorted, so each group of children is ascending by id as well.
  const childrenByParentId = Map.groupBy(skills, ({ parentId }) => parentId);

  const getSkill = (skillId: SkillId): Skill => {
    const skill = skillsById.get(skillId);
    if (skill === undefined) throw new UnknownSkillError(skillId);
    return skill;
  };

  // A skill with no children or no prerequisites has no map entry, so an unknown id would
  // look the same as a leaf. This is the check that tells them apart; it is called only for
  // its throw.
  const assertSkillExists = (skillId: SkillId): void => {
    getSkill(skillId);
  };

  return {
    skills,
    hasSkill: (skillId) => skillsById.has(skillId),
    getSkill,
    getParent: (skillId) => {
      const { parentId } = getSkill(skillId);
      // A parent that is not in the file was rejected above, so this lookup cannot throw.
      return parentId === null ? null : getSkill(parentId);
    },
    getChildren: (skillId) => {
      assertSkillExists(skillId);
      return childrenByParentId.get(skillId) ?? [];
    },
    getPrerequisites: (skillId) => {
      assertSkillExists(skillId);
      return prerequisitesBySkillId.get(skillId) ?? [];
    },
  };
}
