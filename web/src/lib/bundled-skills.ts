import skillsFile from '../../../data/skills.json' with { type: 'json' };
import { createSkillCatalog } from './skill-catalog.ts';

// data/skills.json is read-only input and no route serves it, so the build carries it into the
// UI. The pickers and every warning show these names instead of numeric ids.
export const SKILL_CATALOG = createSkillCatalog(skillsFile);
