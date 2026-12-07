import { afterEach, describe, expect, it } from 'vitest';

import type { AppDatabase } from '../../src/db/client.ts';
import { skillProfiles } from '../../src/db/schema.ts';
import { createSkillProfileRepository } from '../../src/db/skill-profile-repository.ts';
import type { SkillProfile } from '../../src/domain/skill-profile.ts';
import { openMigratedDatabase } from '../support/open-migrated-database.ts';

const PYTHON = 75;
const JAVASCRIPT = 7;
const UNUSED_ID = 4_242;

// Listed Python first on purpose: the repository must hand skills back ascending by id.
function exampleProfile(overrides: Partial<SkillProfile> = {}): SkillProfile {
  return {
    skills: [
      { skillId: PYTHON, level: 4, yearsOfExperience: 6.5 },
      { skillId: JAVASCRIPT, level: 2, yearsOfExperience: 0 },
    ],
    goal: { type: 'role', text: 'AI engineer building RAG apps' },
    dailyMinutes: 60,
    ...overrides,
  };
}

describe('createSkillProfileRepository', () => {
  const opened: AppDatabase[] = [];

  const setUp = () => {
    const database = openMigratedDatabase();
    opened.push(database);
    return { database, repository: createSkillProfileRepository(database.db) };
  };

  afterEach(() => {
    for (const { close } of opened.splice(0)) close();
  });

  it('stores a profile and returns it with its id, skills ascending by skill id', () => {
    // Arrange
    const { repository } = setUp();

    // Act
    const stored = repository.create(exampleProfile());

    // Assert
    expect(stored).toEqual({
      id: 1,
      skills: [
        { skillId: JAVASCRIPT, level: 2, yearsOfExperience: 0 },
        { skillId: PYTHON, level: 4, yearsOfExperience: 6.5 },
      ],
      goal: { type: 'role', text: 'AI engineer building RAG apps' },
      dailyMinutes: 60,
    });
  });

  it('finds a stored profile by id, exactly as create returned it', () => {
    const { repository } = setUp();
    const stored = repository.create(exampleProfile());

    expect(repository.findById(stored.id)).toEqual(stored);
  });

  it('stores a profile with no skills', () => {
    const { repository } = setUp();

    const stored = repository.create(exampleProfile({ skills: [] }));

    expect(stored.skills).toEqual([]);
    expect(repository.findById(stored.id)).toEqual(stored);
  });

  it('returns undefined for an id that was never stored', () => {
    const { repository } = setUp();
    repository.create(exampleProfile());

    expect(repository.findById(UNUSED_ID)).toBeUndefined();
  });

  it('keeps two profiles apart', () => {
    const { repository } = setUp();
    const first = repository.create(exampleProfile());
    const second = repository.create(
      exampleProfile({
        skills: [{ skillId: JAVASCRIPT, level: 1, yearsOfExperience: 0.5 }],
        goal: { type: 'project', text: 'Ship a Svelte app' },
      }),
    );

    expect(second.id).not.toBe(first.id);
    expect(repository.findById(first.id)?.skills).toHaveLength(2);
    expect(repository.findById(second.id)).toEqual(second);
    expect(repository.findById(second.id)?.skills).toEqual([
      { skillId: JAVASCRIPT, level: 1, yearsOfExperience: 0.5 },
    ]);
  });

  it('stores nothing when a skill row is refused', () => {
    // Arrange: the domain would reject a repeated skill, so this goes around it.
    const { database, repository } = setUp();
    const repeatedSkill = { skillId: PYTHON, level: 2, yearsOfExperience: 1 } as const;

    // Act
    const run = (): void => {
      repository.create(exampleProfile({ skills: [repeatedSkill, repeatedSkill] }));
    };

    // Assert: the profile row is rolled back with the skill rows.
    expect(run).toThrow();
    expect(database.db.select().from(skillProfiles).all()).toEqual([]);
  });

  describe('setSkillLevel', () => {
    const REDIS = 19;

    it('adds a row at 0 years for a skill the profile did not know, skills still ascending', () => {
      // Arrange
      const { repository } = setUp();
      const { id } = repository.create(exampleProfile());

      // Act
      repository.setSkillLevel(id, REDIS, 3);

      // Assert
      expect(repository.findById(id)?.skills).toEqual([
        { skillId: JAVASCRIPT, level: 2, yearsOfExperience: 0 },
        { skillId: REDIS, level: 3, yearsOfExperience: 0 },
        { skillId: PYTHON, level: 4, yearsOfExperience: 6.5 },
      ]);
    });

    it('sets the level of a skill the profile knows and keeps its years', () => {
      const { repository } = setUp();
      const { id } = repository.create(exampleProfile());

      repository.setSkillLevel(id, PYTHON, 3);

      expect(repository.findById(id)?.skills).toContainEqual({
        skillId: PYTHON,
        level: 3,
        yearsOfExperience: 6.5,
      });
    });

    it('leaves the other profiles alone', () => {
      const { repository } = setUp();
      const first = repository.create(exampleProfile());
      const second = repository.create(exampleProfile());

      repository.setSkillLevel(second.id, JAVASCRIPT, 4);

      expect(repository.findById(first.id)).toEqual(first);
    });

    it('refuses a level that is not stored, around the type system', () => {
      const { repository } = setUp();
      const { id } = repository.create(exampleProfile());
      const notALevel = 0 as never;

      expect(() => {
        repository.setSkillLevel(id, REDIS, notALevel);
      }).toThrow();
    });

    it('refuses a profile that does not exist', () => {
      const { repository } = setUp();

      expect(() => {
        repository.setSkillLevel(UNUSED_ID, REDIS, 2);
      }).toThrow();
    });
  });
});
