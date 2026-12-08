import { sql } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';

import type { AppDatabase } from '../../src/db/client.ts';
import { createPathVersionRepository } from '../../src/db/path-version-repository.ts';
import { createSkillProfileRepository } from '../../src/db/skill-profile-repository.ts';
import { PathVersionConflictError } from '../../src/domain/errors.ts';
import { type PathVersion, planLearningPath } from '../../src/domain/learning-path.ts';
import { openMigratedDatabase } from '../support/open-migrated-database.ts';
import {
  EXAMPLE_1_GOAL,
  EXAMPLE_3_GOAL,
  PERSONA_SKILL_GRAPH,
  PERSONA_SKILLS,
} from '../support/persona-skill-graph.ts';

const UNUSED_PROFILE_ID = 4_242;
const UNUSED_VERSION = 99;

// What run throws, so a test can check more than its class and message; undefined if it returns.
function thrownBy(run: () => void): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
}

const PERSONA_PROFILE = {
  skills: PERSONA_SKILLS,
  goal: { type: 'role', text: 'AI engineer building RAG apps' },
  dailyMinutes: 60,
} as const;

// Example 1 of docs/domain.md section 10 as version 1, and example 3 as version 2.
const VERSION_1: PathVersion = {
  version: 1,
  ...planLearningPath({ skills: PERSONA_SKILLS }, EXAMPLE_1_GOAL, PERSONA_SKILL_GRAPH),
};
const VERSION_2: PathVersion = {
  version: 2,
  ...planLearningPath({ skills: PERSONA_SKILLS }, EXAMPLE_3_GOAL, PERSONA_SKILL_GRAPH),
};

describe('createPathVersionRepository', () => {
  const opened: AppDatabase[] = [];

  const setUp = () => {
    const database = openMigratedDatabase();
    opened.push(database);
    const profiles = createSkillProfileRepository(database.db);
    return {
      database,
      repository: createPathVersionRepository(database.db),
      createProfileId: (): number => profiles.create(PERSONA_PROFILE).id,
    };
  };

  afterEach(() => {
    for (const { close } of opened.splice(0)) close();
  });

  it('stores a version and finds it by number, equal to what was stored', () => {
    // Arrange
    const { repository, createProfileId } = setUp();
    const profileId = createProfileId();

    // Act
    repository.create(profileId, VERSION_1);

    // Assert
    expect(repository.findByNumber(profileId, 1)).toEqual(VERSION_1);
  });

  it('stores a version with no steps', () => {
    const { repository, createProfileId } = setUp();
    const profileId = createProfileId();
    const empty: PathVersion = { version: 1, steps: [], totalHours: 0, warnings: [] };

    repository.create(profileId, empty);

    expect(repository.findByNumber(profileId, 1)).toEqual(empty);
  });

  it('returns undefined for a number the profile never stored', () => {
    const { repository, createProfileId } = setUp();
    const profileId = createProfileId();
    repository.create(profileId, VERSION_1);

    expect(repository.findByNumber(profileId, UNUSED_VERSION)).toBeUndefined();
  });

  it('finds the latest as the highest version number, whatever the order of writing', () => {
    const { repository, createProfileId } = setUp();
    const profileId = createProfileId();
    repository.create(profileId, VERSION_2);
    repository.create(profileId, VERSION_1);

    expect(repository.findLatest(profileId)).toEqual(VERSION_2);
  });

  it('returns undefined as the latest of a profile with no version yet', () => {
    const { repository, createProfileId } = setUp();
    const profileId = createProfileId();

    expect(repository.findLatest(profileId)).toBeUndefined();
  });

  it('keeps the versions of two profiles apart', () => {
    const { repository, createProfileId } = setUp();
    const first = createProfileId();
    const second = createProfileId();
    repository.create(first, VERSION_1);
    repository.create(second, VERSION_2);

    expect(repository.findLatest(first)).toEqual(VERSION_1);
    expect(repository.findByNumber(first, 2)).toBeUndefined();
    expect(repository.findLatest(second)).toEqual(VERSION_2);
  });

  it('refuses a number the profile already has as a conflict and keeps the first version', () => {
    const { repository, createProfileId } = setUp();
    const profileId = createProfileId();
    repository.create(profileId, VERSION_1);

    const run = (): void => {
      repository.create(profileId, { ...VERSION_2, version: 1 });
    };

    expect(run).toThrow(PathVersionConflictError);
    expect(run).toThrow(`Path version 1 of skill profile ${String(profileId)} is already stored`);
    expect(thrownBy(run)).toHaveProperty('cause.code', 'SQLITE_CONSTRAINT_PRIMARYKEY');
    expect(repository.findByNumber(profileId, 1)).toEqual(VERSION_1);
  });

  // A missing profile is a bug in the caller, which checks the profile first, so it must stay an
  // unexpected error and never read as a race another request won.
  it('refuses a version for a profile that does not exist, and not as a conflict', () => {
    const { repository } = setUp();

    const run = (): void => {
      repository.create(UNUSED_PROFILE_ID, VERSION_1);
    };

    expect(thrownBy(run)).toHaveProperty('code', 'SQLITE_CONSTRAINT_FOREIGNKEY');
    expect(run).not.toThrow(PathVersionConflictError);
  });

  it('throws on a stored row that no longer matches the domain schema, and answers no garbage', () => {
    // Arrange: a row written around the repository, with a step that is not a path step.
    const { database, repository, createProfileId } = setUp();
    const profileId = createProfileId();
    database.db.run(
      sql`insert into path_versions (profile_id, version, total_hours, steps, warnings) values (${profileId}, 1, 0, '[{}]', '[]')`,
    );

    // Act, Assert
    expect(() => repository.findByNumber(profileId, 1)).toThrow();
    expect(() => repository.findLatest(profileId)).toThrow();
  });
});
