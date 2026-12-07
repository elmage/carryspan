import { sql } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';

import type { AppDatabase } from '../../src/db/client.ts';
import { openMigratedDatabase } from '../support/open-migrated-database.ts';

const PYTHON = 75;
const MISSING_PROFILE_ID = 99;

// Drizzle wraps a driver error in one whose message is only the failed query. The SQLite text
// that names the constraint is on its cause.
function sqliteMessageOf(run: () => void): string {
  try {
    run();
  } catch (error: unknown) {
    return error instanceof Error && error.cause instanceof Error
      ? error.cause.message
      : String(error);
  }
  return 'did not throw';
}

// Raw SQL on purpose: these rows are written around the domain and the typed schema, which is
// the case the CHECK constraints and foreign key exist for.
describe('skill profile tables', () => {
  const opened: AppDatabase[] = [];

  const setUp = () => {
    const database = openMigratedDatabase();
    opened.push(database);
    const { db } = database;
    const insertProfile = ({
      goalType = 'role',
      goalText = 'Learn Rust',
      dailyMinutes = 60,
    }: { goalType?: string; goalText?: string; dailyMinutes?: number } = {}): number => {
      db.run(
        sql`insert into skill_profiles (goal_type, goal_text, daily_minutes) values (${goalType}, ${goalText}, ${dailyMinutes})`,
      );
      return db.all<{ id: number }>(sql`select max(id) as id from skill_profiles`)[0]?.id ?? 0;
    };
    const insertSkill = (profileId: number, level = 2, years = 1, skillId = PYTHON): void => {
      db.run(
        sql`insert into skill_profile_skills (profile_id, skill_id, level, years_of_experience) values (${profileId}, ${skillId}, ${level}, ${years})`,
      );
    };
    const countSkills = (): number =>
      db.all<{ total: number }>(sql`select count(*) as total from skill_profile_skills`)[0]
        ?.total ?? -1;
    return { db, insertProfile, insertSkill, countSkills };
  };

  afterEach(() => {
    for (const { close } of opened.splice(0)) close();
  });

  it.each([0, 5])('refuses level %i, which is not a stored level', (level) => {
    const { insertProfile, insertSkill } = setUp();
    const profileId = insertProfile();

    expect(
      sqliteMessageOf(() => {
        insertSkill(profileId, level);
      }),
    ).toMatch(/CHECK constraint failed: skill_profile_skills_level_is_stored/);
  });

  it('refuses negative years of experience', () => {
    const { insertProfile, insertSkill } = setUp();
    const profileId = insertProfile();

    expect(
      sqliteMessageOf(() => {
        insertSkill(profileId, 2, -0.5);
      }),
    ).toMatch(/CHECK constraint failed: skill_profile_skills_years_not_negative/);
  });

  it.each([14, 481])('refuses %i daily minutes', (dailyMinutes) => {
    const { insertProfile } = setUp();

    expect(sqliteMessageOf(() => insertProfile({ dailyMinutes }))).toMatch(
      /CHECK constraint failed: skill_profiles_daily_minutes_in_range/,
    );
  });

  it('refuses a goal type the domain does not know', () => {
    const { insertProfile } = setUp();

    expect(sqliteMessageOf(() => insertProfile({ goalType: 'hobby' }))).toMatch(
      /CHECK constraint failed: skill_profiles_goal_type_is_known/,
    );
  });

  it.each([
    ['empty', ''],
    ['501 characters long', 'a'.repeat(501)],
  ])('refuses a goal text that is %s', (_description, goalText) => {
    const { insertProfile } = setUp();

    expect(sqliteMessageOf(() => insertProfile({ goalText }))).toMatch(
      /CHECK constraint failed: skill_profiles_goal_text_length/,
    );
  });

  it.each([0, -1])('refuses the skill id %i, which no graph skill has', (skillId) => {
    const { insertProfile, insertSkill } = setUp();
    const profileId = insertProfile();

    expect(
      sqliteMessageOf(() => {
        insertSkill(profileId, 2, 1, skillId);
      }),
    ).toMatch(/CHECK constraint failed: skill_profile_skills_skill_id_is_positive/);
  });

  it('refuses a skill row for a profile that does not exist', () => {
    const { insertSkill } = setUp();

    expect(
      sqliteMessageOf(() => {
        insertSkill(MISSING_PROFILE_ID);
      }),
    ).toMatch(/FOREIGN KEY constraint failed/);
  });

  it('refuses the same skill twice in one profile', () => {
    const { insertProfile, insertSkill } = setUp();
    const profileId = insertProfile();
    insertSkill(profileId);

    expect(
      sqliteMessageOf(() => {
        insertSkill(profileId);
      }),
    ).toMatch(
      /UNIQUE constraint failed: skill_profile_skills\.profile_id, skill_profile_skills\.skill_id/,
    );
  });

  it('deletes the skill rows together with their profile', () => {
    const { db, insertProfile, insertSkill, countSkills } = setUp();
    const profileId = insertProfile();
    insertSkill(profileId);

    db.run(sql`delete from skill_profiles where id = ${profileId}`);

    expect(countSkills()).toBe(0);
  });
});

// Raw SQL again: the rows go around the repository, which is what the constraints are for.
describe('path version table', () => {
  const opened: AppDatabase[] = [];
  const PROFILE_ID = 1;

  const setUp = () => {
    const database = openMigratedDatabase();
    opened.push(database);
    const { db } = database;
    db.run(
      sql`insert into skill_profiles (goal_type, goal_text, daily_minutes) values ('role', 'Learn Rust', 60)`,
    );
    const insertVersion = ({
      profileId = PROFILE_ID,
      version = 1,
      totalHours = 0,
      steps = '[]',
      warnings = '[]',
    }: {
      profileId?: number;
      version?: number;
      totalHours?: number;
      steps?: string;
      warnings?: string;
    } = {}): void => {
      db.run(
        sql`insert into path_versions (profile_id, version, total_hours, steps, warnings) values (${profileId}, ${version}, ${totalHours}, ${steps}, ${warnings})`,
      );
    };
    const countVersions = (): number =>
      db.all<{ total: number }>(sql`select count(*) as total from path_versions`)[0]?.total ?? -1;
    return { db, insertVersion, countVersions };
  };

  afterEach(() => {
    for (const { close } of opened.splice(0)) close();
  });

  it.each([0, -1])('refuses the version number %i', (version) => {
    const { insertVersion } = setUp();

    expect(
      sqliteMessageOf(() => {
        insertVersion({ version });
      }),
    ).toMatch(/CHECK constraint failed: path_versions_version_is_positive/);
  });

  it('refuses negative total hours', () => {
    const { insertVersion } = setUp();

    expect(
      sqliteMessageOf(() => {
        insertVersion({ totalHours: -1 });
      }),
    ).toMatch(/CHECK constraint failed: path_versions_total_hours_not_negative/);
  });

  it.each([
    ['an object', '{}'],
    ['a number', '5'],
    ['a string', '"steps"'],
  ])('refuses steps that are %s, not a list', (_description, steps) => {
    const { insertVersion } = setUp();

    expect(
      sqliteMessageOf(() => {
        insertVersion({ steps });
      }),
    ).toMatch(/CHECK constraint failed: path_versions_steps_is_a_list/);
  });

  it.each([
    ['an object', '{}'],
    ['null', 'null'],
  ])('refuses warnings that are %s, not a list', (_description, warnings) => {
    const { insertVersion } = setUp();

    expect(
      sqliteMessageOf(() => {
        insertVersion({ warnings });
      }),
    ).toMatch(/CHECK constraint failed: path_versions_warnings_is_a_list/);
  });

  it('refuses a version for a profile that does not exist', () => {
    const { insertVersion } = setUp();

    expect(
      sqliteMessageOf(() => {
        insertVersion({ profileId: MISSING_PROFILE_ID });
      }),
    ).toMatch(/FOREIGN KEY constraint failed/);
  });

  it('refuses the same version number twice for one profile', () => {
    const { insertVersion } = setUp();
    insertVersion();

    expect(
      sqliteMessageOf(() => {
        insertVersion();
      }),
    ).toMatch(/UNIQUE constraint failed: path_versions\.profile_id, path_versions\.version/);
  });

  it('accepts the same version number for two profiles', () => {
    const { db, insertVersion, countVersions } = setUp();
    db.run(
      sql`insert into skill_profiles (goal_type, goal_text, daily_minutes) values ('role', 'Learn Go', 30)`,
    );
    insertVersion({ profileId: PROFILE_ID });

    insertVersion({ profileId: 2 });

    expect(countVersions()).toBe(2);
  });

  it('deletes the versions together with their profile', () => {
    const { db, insertVersion, countVersions } = setUp();
    insertVersion();

    db.run(sql`delete from skill_profiles where id = ${PROFILE_ID}`);

    expect(countVersions()).toBe(0);
  });
});
