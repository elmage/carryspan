import { asc, eq } from 'drizzle-orm';

import type { SkillProfile, StoredSkillProfile } from '../domain/skill-profile.ts';
import type { DrizzleDatabase } from './client.ts';
import { skillProfileSkills, skillProfiles } from './schema.ts';

export interface SkillProfileRepository {
  // The profile must already be validated against the graph: this layer stores what it is given.
  readonly create: (profile: SkillProfile) => StoredSkillProfile;
  readonly findById: (id: number) => StoredSkillProfile | undefined;
}

// The read helpers run inside create's transaction and outside it, so they take either.
type SelectableDatabase = Pick<DrizzleDatabase, 'select'>;

export function createSkillProfileRepository(db: DrizzleDatabase): SkillProfileRepository {
  return {
    create: (profile) =>
      db.transaction((transaction) => {
        const { id } = transaction
          .insert(skillProfiles)
          .values({
            goalType: profile.goal.type,
            goalText: profile.goal.text,
            dailyMinutes: profile.dailyMinutes,
          })
          .returning({ id: skillProfiles.id })
          .get();
        // Drizzle refuses an insert with no rows, and a profile may know no skill yet.
        if (profile.skills.length > 0) {
          transaction
            .insert(skillProfileSkills)
            .values(profile.skills.map((skill) => ({ ...skill, profileId: id })))
            .run();
        }
        return { ...profile, skills: readSkills(transaction, id), id };
      }),
    findById: (id) => readProfile(db, id),
  };
}

function readProfile(database: SelectableDatabase, id: number): StoredSkillProfile | undefined {
  const row = database.select().from(skillProfiles).where(eq(skillProfiles.id, id)).get();
  if (row === undefined) return undefined;
  return {
    id: row.id,
    skills: readSkills(database, id),
    goal: { type: row.goalType, text: row.goalText },
    dailyMinutes: row.dailyMinutes,
  };
}

// Ascending by skill id, so the order never depends on the order they were written in.
function readSkills(database: SelectableDatabase, profileId: number): StoredSkillProfile['skills'] {
  return database
    .select({
      skillId: skillProfileSkills.skillId,
      level: skillProfileSkills.level,
      yearsOfExperience: skillProfileSkills.yearsOfExperience,
    })
    .from(skillProfileSkills)
    .where(eq(skillProfileSkills.profileId, profileId))
    .orderBy(asc(skillProfileSkills.skillId))
    .all();
}
