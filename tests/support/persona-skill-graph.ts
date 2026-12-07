import type { GoalSkills } from '../../src/domain/gap-analysis.ts';
import { type SkillGraph, buildSkillGraph } from '../../src/domain/skill-graph.ts';
import type { SkillProfile } from '../../src/domain/skill-profile.ts';

// Real ids, names and parents from data/skills.json and the overlay edges between them, so the
// worked examples of docs/domain.md section 10 run on an inline graph with no file reads. The
// route tests run the same examples against the real data files.
export const PHP = 1;
export const LARAVEL = 4;
export const MYSQL = 5;
export const JAVASCRIPT = 7;
export const DOCKER = 13;
export const POSTGRESQL = 14;
export const REDIS = 19;
export const PYTHON = 75;
export const KUBERNETES = 88;
export const SQL = 92;
export const DEVOPS = 177;
export const API = 221;
export const GIT = 233;
export const REST_API = 377;
export const OPENAI_API = 558;
export const PROMPT_ENGINEERING = 559;
export const LANGCHAIN = 612;
export const RAG = 1319;
export const AI = 1336;
export const AI_ENGINEERING = 1574;
export const CLAUDE_CODE = 1628;

export const PERSONA_SKILL_GRAPH: SkillGraph = buildSkillGraph(
  [
    { id: PHP, name: 'PHP', parent_id: null },
    { id: LARAVEL, name: 'Laravel', parent_id: PHP },
    { id: MYSQL, name: 'MySQL', parent_id: SQL },
    { id: JAVASCRIPT, name: 'JavaScript', parent_id: null },
    { id: DOCKER, name: 'Docker', parent_id: null },
    { id: POSTGRESQL, name: 'PostgreSQL', parent_id: SQL },
    { id: REDIS, name: 'Redis', parent_id: null },
    { id: PYTHON, name: 'Python', parent_id: null },
    { id: KUBERNETES, name: 'Kubernetes', parent_id: DEVOPS },
    { id: SQL, name: 'SQL', parent_id: null },
    { id: DEVOPS, name: 'DevOps', parent_id: null },
    { id: API, name: 'API', parent_id: null },
    { id: GIT, name: 'Git', parent_id: null },
    { id: REST_API, name: 'REST API', parent_id: API },
    { id: OPENAI_API, name: 'OpenAI API', parent_id: AI },
    { id: PROMPT_ENGINEERING, name: 'Prompt Engineering', parent_id: null },
    { id: LANGCHAIN, name: 'LangChain', parent_id: PYTHON },
    { id: RAG, name: 'RAG', parent_id: null },
    { id: AI, name: 'AI', parent_id: null },
    { id: AI_ENGINEERING, name: 'AI Engineering', parent_id: AI },
    { id: CLAUDE_CODE, name: 'Claude Code', parent_id: null },
  ],
  {
    version: 1,
    prerequisites: [
      { skillId: KUBERNETES, requires: [{ skillId: DOCKER, minimumLevel: 2 }] },
      { skillId: PROMPT_ENGINEERING, requires: [{ skillId: AI, minimumLevel: 1 }] },
      { skillId: LANGCHAIN, requires: [{ skillId: OPENAI_API, minimumLevel: 1 }] },
      {
        skillId: RAG,
        requires: [
          { skillId: OPENAI_API, minimumLevel: 2 },
          { skillId: PROMPT_ENGINEERING, minimumLevel: 2 },
        ],
      },
      { skillId: AI_ENGINEERING, requires: [{ skillId: PYTHON, minimumLevel: 2 }] },
    ],
  },
);

// The invented persona of section 10: six years of Laravel, aiming to build RAG apps.
export const PERSONA_SKILLS: SkillProfile['skills'] = [
  { skillId: PHP, level: 4, yearsOfExperience: 6 },
  { skillId: LARAVEL, level: 4, yearsOfExperience: 6 },
  { skillId: MYSQL, level: 3, yearsOfExperience: 5 },
  { skillId: REST_API, level: 3, yearsOfExperience: 4 },
  { skillId: GIT, level: 3, yearsOfExperience: 6 },
  { skillId: JAVASCRIPT, level: 2, yearsOfExperience: 2 },
  { skillId: REDIS, level: 1, yearsOfExperience: 1 },
  { skillId: DOCKER, level: 1, yearsOfExperience: 0.5 },
  { skillId: POSTGRESQL, level: 1, yearsOfExperience: 0.5 },
];

// The persona with these skills set. A skill that already has a row is replaced, never listed
// twice, because a profile holds each skill once.
export function withPersonaSkills(
  ...changes: SkillProfile['skills']
): Pick<SkillProfile, 'skills'> {
  const changedSkillIds = new Set(changes.map(({ skillId }) => skillId));
  return {
    skills: [...PERSONA_SKILLS.filter(({ skillId }) => !changedSkillIds.has(skillId)), ...changes],
  };
}

// The ai-engineer-rag template of section 6.
export const AI_ENGINEER_RAG_TARGETS: GoalSkills['targets'] = [
  { skillId: AI, level: 1 },
  { skillId: AI_ENGINEERING, level: 2 },
  { skillId: PROMPT_ENGINEERING, level: 3 },
  { skillId: RAG, level: 3 },
  { skillId: OPENAI_API, level: 2 },
  { skillId: CLAUDE_CODE, level: 2 },
  { skillId: PYTHON, level: 3 },
  { skillId: LANGCHAIN, level: 2 },
  { skillId: POSTGRESQL, level: 2 },
  { skillId: DOCKER, level: 2 },
  { skillId: REST_API, level: 3 },
];

// Example 1 of section 10: the template as it is.
export const EXAMPLE_1_GOAL: GoalSkills = {
  targets: AI_ENGINEER_RAG_TARGETS,
  excludedSkillIds: [],
};

// Example 3: Redis added, Docker and Prompt Engineering removed.
export const EXAMPLE_3_GOAL: GoalSkills = {
  targets: [...AI_ENGINEER_RAG_TARGETS, { skillId: REDIS, level: 2 }],
  excludedSkillIds: [DOCKER, PROMPT_ENGINEERING],
};
