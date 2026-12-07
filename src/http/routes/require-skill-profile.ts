import type { SkillProfileRepository } from '../../db/skill-profile-repository.ts';
import { SkillProfileNotFoundError } from '../../domain/errors.ts';
import type { StoredSkillProfile } from '../../domain/skill-profile.ts';

// The repository answers "not found" with undefined; a route turns that into the typed error
// the error handler maps to a 404.
export function requireSkillProfile(
  skillProfiles: SkillProfileRepository,
  id: number,
): StoredSkillProfile {
  const profile = skillProfiles.findById(id);
  if (profile === undefined) throw new SkillProfileNotFoundError(id);
  return profile;
}
