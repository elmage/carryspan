import fc from 'fast-check';

import { loadSkillGraph } from '../../src/load-skill-graph.ts';

// The real 100 skills and the real overlay, so a path is checked against the data it ships with.
export const SKILL_GRAPH = loadSkillGraph();
export const SKILL_IDS = SKILL_GRAPH.skills.map(({ id }) => id);
export const PROPERTY_RUN_COUNT = 300;
// Bounds of the random inputs: wide enough to mix many skills, narrow enough that a goal often
// leaves part of the 100 skills out.
const MAXIMUM_PROFILE_SKILLS = 60;
const MAXIMUM_TARGETS = 40;
const MAXIMUM_EXCLUDED_SKILLS = 30;

const skillIdArbitrary = fc.constantFrom(...SKILL_IDS);
const levelArbitrary = fc.constantFrom(1, 2, 3, 4);

export const profileSkillsArbitrary = fc.uniqueArray(
  fc.record({
    skillId: skillIdArbitrary,
    level: levelArbitrary,
    yearsOfExperience: fc.constant(1),
  }),
  { selector: ({ skillId }) => skillId, maxLength: MAXIMUM_PROFILE_SKILLS },
);

export const targetsArbitrary = fc.uniqueArray(
  fc.record({ skillId: skillIdArbitrary, level: levelArbitrary }),
  { selector: ({ skillId }) => skillId, maxLength: MAXIMUM_TARGETS },
);

export const excludedSkillIdsArbitrary = fc.uniqueArray(skillIdArbitrary, {
  maxLength: MAXIMUM_EXCLUDED_SKILLS,
});
