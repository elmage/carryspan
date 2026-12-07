import { sql } from 'drizzle-orm';
import { check, integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import type { PathVersion } from '../domain/learning-path.ts';
import { type Level, levelSchema } from '../domain/levels.ts';
import {
  GOAL_TYPES,
  MAXIMUM_DAILY_MINUTES,
  MAXIMUM_GOAL_TEXT_LENGTH,
  MINIMUM_DAILY_MINUTES,
} from '../domain/skill-profile.ts';

// The checks below repeat the domain bounds so a row written around the domain still cannot
// hold an impossible value. They are inlined, not bound as parameters: DDL has none. The
// values come from domain constants, never from a request.
const storedLevels = sql.raw([...levelSchema.values].join(', '));
const knownGoalTypes = sql.raw(GOAL_TYPES.map((goalType) => `'${goalType}'`).join(', '));

export const skillProfiles = sqliteTable(
  'skill_profiles',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    goalType: text('goal_type', { enum: GOAL_TYPES }).notNull(),
    goalText: text('goal_text').notNull(),
    dailyMinutes: integer('daily_minutes').notNull(),
  },
  (table) => [
    check(
      'skill_profiles_daily_minutes_in_range',
      sql`${table.dailyMinutes} between ${sql.raw(String(MINIMUM_DAILY_MINUTES))} and ${sql.raw(String(MAXIMUM_DAILY_MINUTES))}`,
    ),
    // enum on goalType narrows the TypeScript type only; this is what holds at run time.
    check('skill_profiles_goal_type_is_known', sql`${table.goalType} in (${knownGoalTypes})`),
    check(
      'skill_profiles_goal_text_length',
      sql`length(${table.goalText}) between 1 and ${sql.raw(String(MAXIMUM_GOAL_TEXT_LENGTH))}`,
    ),
  ],
);

// One row per skill the profile knows. A skill with no row is level 0 (docs/domain.md section
// 1), so level 0 is never stored. skill_id has no foreign key: the skills live in
// data/skills.json, not in this database, and the domain checks them before a write.
export const skillProfileSkills = sqliteTable(
  'skill_profile_skills',
  {
    profileId: integer('profile_id')
      .notNull()
      .references(() => skillProfiles.id, { onDelete: 'cascade' }),
    skillId: integer('skill_id').notNull(),
    // $type narrows the TypeScript type only. The check below is what guarantees it at run time.
    level: integer('level').$type<Level>().notNull(),
    yearsOfExperience: real('years_of_experience').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.profileId, table.skillId] }),
    check('skill_profile_skills_skill_id_is_positive', sql`${table.skillId} > 0`),
    check('skill_profile_skills_level_is_stored', sql`${table.level} in (${storedLevels})`),
    check('skill_profile_skills_years_not_negative', sql`${table.yearsOfExperience} >= 0`),
  ],
);

// A stored path version is an immutable snapshot: written once, read whole, and no query looks
// inside it, so the steps and the warnings are JSON text and not tables of their own. The domain
// schemas parse them on every read, because a JSON column holds any JSON (docs/domain.md
// section 9). What the CHECKs below can hold is the shape of the row and that both are lists.
export const pathVersions = sqliteTable(
  'path_versions',
  {
    profileId: integer('profile_id')
      .notNull()
      .references(() => skillProfiles.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    totalHours: integer('total_hours').notNull(),
    // $type narrows the TypeScript type only; the repository parses what it reads.
    steps: text('steps', { mode: 'json' }).$type<PathVersion['steps']>().notNull(),
    warnings: text('warnings', { mode: 'json' }).$type<PathVersion['warnings']>().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.profileId, table.version] }),
    check('path_versions_version_is_positive', sql`${table.version} >= 1`),
    check('path_versions_total_hours_not_negative', sql`${table.totalHours} >= 0`),
    check('path_versions_steps_is_a_list', sql`json_type(${table.steps}) = 'array'`),
    check('path_versions_warnings_is_a_list', sql`json_type(${table.warnings}) = 'array'`),
  ],
);
