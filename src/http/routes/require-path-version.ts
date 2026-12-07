import type { PathVersionRepository } from '../../db/path-version-repository.ts';
import { PathVersionNotFoundError } from '../../domain/errors.ts';
import type { PathVersion } from '../../domain/learning-path.ts';

// The repository answers "not found" with undefined; a route turns that into the typed error
// the error handler maps to a 404. The profile must be looked up first: a profile that does not
// exist has no versions either, and its 404 is the one to report.
export function requireLatestPathVersion(
  pathVersions: PathVersionRepository,
  profileId: number,
): PathVersion {
  const latest = pathVersions.findLatest(profileId);
  if (latest === undefined) throw new PathVersionNotFoundError(profileId);
  return latest;
}

export function requirePathVersion(
  pathVersions: PathVersionRepository,
  profileId: number,
  version: number,
): PathVersion {
  const found = pathVersions.findByNumber(profileId, version);
  if (found === undefined) throw new PathVersionNotFoundError(profileId, version);
  return found;
}
