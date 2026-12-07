import { asc, eq } from 'drizzle-orm';

import type { Level } from '../domain/levels.ts';
import type { SkillProfile, StoredSkillProfile } from '../domain/skill-profile.ts';
import type { SkillId } from '../domain/skill.ts';
import type { DrizzleDatabase } from './client.ts';
import { skillProfileSkills, skillProfiles } from './schema.ts';

// Years are what the user reports. A skill that joins the profile because a step was done has no
// reported time yet, so its row starts at none.
const NO_EXPERIENCE_YEARS = 0;

export interface SkillProfileRepository {
  // The profile must already be validated against the graph: this layer stores what it is given.
  readonly create: (profile: SkillProfile) => StoredSkillProfile;
  readonly findById: (id: number) => StoredSkillProfile | undefined;
  // Sets the level of one skill: a new row for a skill the profile did not know, at 0 years, or
  // the new level on its row, keeping the years. The profile must exist and the skill must be in
  // the graph; this layer stores what it is given.
  readonly setSkillLevel: (profileId: number, skillId: SkillId, level: Level) => void;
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
    // Years are what the user reports, so a level change never touches them. The CHECK on level
    // and the foreign key on the profile refuse what the domain should have caught.
    setSkillLevel: (profileId, skillId, level) => {
      db.insert(skillProfileSkills)
        .values({ profileId, skillId, level, yearsOfExperience: NO_EXPERIENCE_YEARS })
        .onConflictDoUpdate({
          target: [skillProfileSkills.profileId, skillProfileSkills.skillId],
          set: { level },
        })
        .run();
    },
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
