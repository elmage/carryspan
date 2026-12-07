import { describe, expect, it } from 'vitest';

import { writeBaselineBrief } from '../../src/domain/baseline-brief.ts';
import { UnknownSkillError } from '../../src/domain/errors.ts';
import type { GapStep } from '../../src/domain/gap-analysis.ts';
import {
  AI,
  AI_ENGINEERING,
  DOCKER,
  LANGCHAIN,
  OPENAI_API,
  PERSONA_SKILL_GRAPH,
  PROMPT_ENGINEERING,
  PYTHON,
  RAG,
} from '../support/persona-skill-graph.ts';

function step(overrides: Partial<GapStep>): GapStep {
  return {
    skillId: PYTHON,
    fromLevel: 0,
    toLevel: 3,
    hours: 56,
    origin: 'goal',
    requiredBy: [],
    ...overrides,
  };
}

function briefOf(overrides: Partial<GapStep>): string {
  return writeBaselineBrief(step(overrides), PERSONA_SKILL_GRAPH);
}

describe('writeBaselineBrief', () => {
  it('writes the Python brief of example 1 in docs/domain.md word for word', () => {
    // Arrange
    const pythonStep = step({ requiredBy: [AI_ENGINEERING] });

    // Act
    const brief = writeBaselineBrief(pythonStep, PERSONA_SKILL_GRAPH);

    // Assert
    expect(brief).toBe(
      'Learn Python to advanced: designs and reviews; debugs without help. ' +
        'Your goal asks for it, and AI Engineering builds on it. About 56 hours.',
    );
  });

  it('says take and from when the profile already has a level', () => {
    const brief = briefOf({ skillId: DOCKER, fromLevel: 1, toLevel: 2, hours: 16 });

    expect(brief).toBe(
      'Take Docker from beginner to intermediate: ships small features alone with the docs open. ' +
        'Your goal asks for it. About 16 hours.',
    );
  });

  it('names the expert level and what it means', () => {
    const brief = briefOf({ skillId: DOCKER, fromLevel: 3, toLevel: 4, hours: 64 });

    expect(brief).toBe(
      'Take Docker from advanced to expert: knows the edge cases and trade-offs; can teach it. ' +
        'Your goal asks for it. About 64 hours.',
    );
  });

  it('names only the skills that build on a step that is there as a prerequisite', () => {
    const brief = briefOf({
      skillId: OPENAI_API,
      toLevel: 1,
      hours: 8,
      origin: 'prerequisite',
      requiredBy: [LANGCHAIN],
    });

    expect(brief).toBe(
      'Learn OpenAI API to beginner: follows a tutorial; needs help on real tasks. ' +
        'LangChain builds on it. About 8 hours.',
    );
  });

  it('joins two skills with and, in the order of requiredBy', () => {
    const brief = briefOf({
      skillId: OPENAI_API,
      origin: 'prerequisite',
      requiredBy: [LANGCHAIN, RAG],
    });

    expect(brief).toContain('LangChain and RAG build on it.');
  });

  it('joins three skills with commas and a last and', () => {
    const brief = briefOf({
      skillId: AI,
      requiredBy: [OPENAI_API, PROMPT_ENGINEERING, AI_ENGINEERING],
    });

    expect(brief).toContain(
      'Your goal asks for it, and OpenAI API, Prompt Engineering and AI Engineering build on it.',
    );
  });

  it('throws UnknownSkillError for a skill that is not in the graph', () => {
    expect(() => briefOf({ skillId: 999_999 })).toThrow(UnknownSkillError);
  });
});
