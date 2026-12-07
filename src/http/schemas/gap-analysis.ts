import { gapAnalysisSchema, goalSkillsSchema } from '../../domain/gap-analysis.ts';

// Example 3 of docs/domain.md section 10, for the persona that POST /skill-profiles shows: the
// ai-engineer-rag targets plus Redis, with Docker and Prompt Engineering removed. A test posts
// it, so it cannot go stale.
const EXAMPLE_GOAL_SKILLS = {
  targets: [
    { skillId: 1336, level: 1 }, // AI
    { skillId: 1574, level: 2 }, // AI Engineering
    { skillId: 559, level: 3 }, // Prompt Engineering
    { skillId: 1319, level: 3 }, // RAG
    { skillId: 558, level: 2 }, // OpenAI API
    { skillId: 1628, level: 2 }, // Claude Code
    { skillId: 75, level: 3 }, // Python
    { skillId: 612, level: 2 }, // LangChain
    { skillId: 14, level: 2 }, // PostgreSQL
    { skillId: 13, level: 2 }, // Docker
    { skillId: 377, level: 3 }, // REST API
    { skillId: 19, level: 2 }, // Redis, added by the user
  ],
  excludedSkillIds: [13, 559], // Docker and Prompt Engineering, removed by the user
};

// Imports only Zod and domain files, so the UI can parse what the route serves (D9).
export const gapAnalysisBodySchema = goalSkillsSchema.meta({
  description:
    'The skills the goal asks for, and the skills the user removed. An added skill is one ' +
    'more target. A removed skill goes in excludedSkillIds: the exclusion wins even while ' +
    'the skill is still listed in targets, and the skill never joins as a prerequisite.',
  examples: [EXAMPLE_GOAL_SKILLS],
});

export const gapAnalysisResponseSchema = gapAnalysisSchema.meta({
  description:
    'One step per skill still to learn, ascending by skill id; the targets the profile ' +
    'already meets; and warnings, sorted by code.',
});
