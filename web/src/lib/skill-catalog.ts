import { z } from 'zod';

import { skillIdSchema } from '../../../src/domain/skill.ts';

export interface CatalogSkill {
  readonly id: number;
  readonly name: string;
  readonly parentId: number | null;
}

export interface SkillCatalog {
  readonly skills: readonly CatalogSkill[];
  readonly nameOf: (skillId: number) => string;
}

// The shape of data/skills.json, which keeps the kit's snake_case.
const skillsFileSchema = z.array(
  z.object({
    id: skillIdSchema,
    name: z.string().min(1),
    parent_id: skillIdSchema.nullable(),
  }),
);

// Throws when the file is not the kit's taxonomy: a broken bundle should fail loudly at start-up,
// not show blank names later.
export function createSkillCatalog(file: unknown): SkillCatalog {
  const skills = skillsFileSchema
    .parse(file)
    .map(({ id, name, parent_id }) => ({ id, name, parentId: parent_id }))
    .toSorted((first, second) => first.name.localeCompare(second.name, 'en'));
  const namesById = new Map(skills.map(({ id, name }) => [id, name]));
  return { skills, nameOf: (skillId) => namesById.get(skillId) ?? `skill ${String(skillId)}` };
}
