import { describe, expect, it } from 'vitest';

import { SKILL_CATALOG } from '../../../web/src/lib/bundled-skills.ts';
import { createSkillCatalog } from '../../../web/src/lib/skill-catalog.ts';

const FILE = [
  { id: 75, name: 'Python', parent_id: null },
  { id: 14, name: 'PostgreSQL', parent_id: 92 },
  { id: 92, name: 'SQL', parent_id: null },
  { id: 13, name: 'docker', parent_id: null },
];

describe('createSkillCatalog', () => {
  it('lists the skills by name, ignoring case, with the parent id in camelCase', () => {
    const { skills } = createSkillCatalog(FILE);

    expect(skills.map(({ name }) => name)).toEqual(['docker', 'PostgreSQL', 'Python', 'SQL']);
    expect(skills.find(({ id }) => id === 14)).toEqual({
      id: 14,
      name: 'PostgreSQL',
      parentId: 92,
    });
  });

  it('answers the name of a skill id', () => {
    expect(createSkillCatalog(FILE).nameOf(75)).toBe('Python');
  });

  it('names an id the file does not hold, so a warning never shows a blank', () => {
    expect(createSkillCatalog(FILE).nameOf(999)).toBe('skill 999');
  });

  it('rejects a file whose entries are not skills', () => {
    expect(() => createSkillCatalog([{ id: 1, parent_id: null }])).toThrow();
    expect(() => createSkillCatalog({ skills: [] })).toThrow();
  });
});

describe('SKILL_CATALOG, the bundled data/skills.json', () => {
  it('holds the 100 skills of the kit, each id once', () => {
    const ids = SKILL_CATALOG.skills.map(({ id }) => id);

    expect(ids).toHaveLength(100);
    expect(new Set(ids).size).toBe(100);
  });

  it('has a parent that is itself a skill, for every skill that has one', () => {
    const ids = new Set(SKILL_CATALOG.skills.map(({ id }) => id));

    const orphans = SKILL_CATALOG.skills.filter(
      ({ parentId }) => parentId !== null && !ids.has(parentId),
    );

    expect(orphans).toEqual([]);
  });
});
