import Database from 'better-sqlite3';
import { and, desc, eq } from 'drizzle-orm';

import { PathVersionConflictError } from '../domain/errors.ts';
import { type PathVersion, pathVersionSchema } from '../domain/learning-path.ts';
import type { DrizzleDatabase } from './client.ts';
import { pathVersions } from './schema.ts';

export interface PathVersionRepository {
  // The profile must exist; the version number is the caller's, and a number a profile already
  // has is refused with PathVersionConflictError, so two replans racing for the same number
  // cannot both store it: the loser may read the latest version and plan again.
  readonly create: (profileId: number, version: PathVersion) => void;
  readonly findLatest: (profileId: number) => PathVersion | undefined;
  readonly findByNumber: (profileId: number, version: number) => PathVersion | undefined;
}

type PathVersionRow = typeof pathVersions.$inferSelect;

export function createPathVersionRepository(db: DrizzleDatabase): PathVersionRepository {
  return {
    create: (profileId, { version, totalHours, steps, warnings }) => {
      try {
        db.insert(pathVersions).values({ profileId, version, totalHours, steps, warnings }).run();
      } catch (error) {
        // Only the primary key means another request won the race. A missing profile breaks the
        // foreign key instead, and that is a bug in the caller, so it escapes as it is.
        if (
          error instanceof Database.SqliteError &&
          error.code === 'SQLITE_CONSTRAINT_PRIMARYKEY'
        ) {
          throw new PathVersionConflictError(profileId, version, { cause: error });
        }
        throw error;
      }
    },
    findLatest: (profileId) =>
      toPathVersion(
        db
          .select()
          .from(pathVersions)
          .where(eq(pathVersions.profileId, profileId))
          .orderBy(desc(pathVersions.version))
          .limit(1)
          .get(),
      ),
    findByNumber: (profileId, version) =>
      toPathVersion(
        db
          .select()
          .from(pathVersions)
          .where(and(eq(pathVersions.profileId, profileId), eq(pathVersions.version, version)))
          .get(),
      ),
  };
}

// A JSON column holds any JSON, and the CHECKs only see that it is a list. The domain schema
// decides what a stored version is, so a row written around this repository throws here and is
// never served as a path.
function toPathVersion(row: PathVersionRow | undefined): PathVersion | undefined {
  if (row === undefined) return undefined;
  const { version, totalHours, steps, warnings } = row;
  return pathVersionSchema.parse({ version, totalHours, steps, warnings });
}
