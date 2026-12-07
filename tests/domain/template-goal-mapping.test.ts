import { describe, expect, it } from 'vitest';

import type { GoalTemplate } from '../../src/domain/goal-templates-file.ts';
import { mapGoalByTemplate } from '../../src/domain/template-goal-mapping.ts';

const NO_MATCH = { templateId: null, targets: [] };

function template(overrides: Partial<GoalTemplate> = {}): GoalTemplate {
  return {
    id: 'ai-engineer-rag',
    name: 'AI engineer building RAG apps',
    type: 'role',
    keywords: ['ai', 'rag', 'llm'],
    targets: [
      { skillId: 1336, level: 1 },
      { skillId: 1319, level: 3 },
    ],
    ...overrides,
  };
}

function role(text: string) {
  return { type: 'role', text } as const;
}

describe('mapGoalByTemplate', () => {
  it('maps the goal of the persona to the ai-engineer-rag targets', () => {
    // Arrange
    const templates = [template(), template({ id: 'backend-python', keywords: ['python'] })];

    // Act
    const mapping = mapGoalByTemplate(role('AI engineer building RAG apps'), templates);

    // Assert
    expect(mapping).toEqual({
      templateId: 'ai-engineer-rag',
      targets: [
        { skillId: 1336, level: 1 },
        { skillId: 1319, level: 3 },
      ],
    });
  });

  it('ignores case and punctuation in the goal text', () => {
    const mapping = mapGoalByTemplate(role('AI-engineer (RAG)!!'), [template()]);

    expect(mapping.templateId).toBe('ai-engineer-rag');
  });

  it('matches whole words only', () => {
    // "drag" holds "rag" and "paid" holds "ai", but neither is that word.
    const mapping = mapGoalByTemplate(role('I want to drag paid items'), [template()]);

    expect(mapping).toEqual(NO_MATCH);
  });

  it('matches a keyword of several words only when its words are side by side', () => {
    const templates = [template({ keywords: ['generative ai'] })];

    expect(mapGoalByTemplate(role('Generative AI developer'), templates).templateId).toBe(
      'ai-engineer-rag',
    );
    expect(mapGoalByTemplate(role('AI that is generative'), templates)).toEqual(NO_MATCH);
  });

  it('reads a keyword and the goal text in the same normalized form', () => {
    const templates = [template({ keywords: ['Node.js'] })];

    const mapping = mapGoalByTemplate(role('node JS developer'), templates);

    expect(mapping.templateId).toBe('ai-engineer-rag');
  });

  it('gives each keyword one point, however often it occurs in the text', () => {
    const once = template({ id: 'once', keywords: ['ai'] });
    const twice = template({ id: 'twice', keywords: ['rag', 'llm'] });

    const mapping = mapGoalByTemplate(role('ai ai ai rag llm'), [once, twice]);

    expect(mapping.templateId).toBe('twice');
  });

  it('picks the template with the highest score', () => {
    const backend = template({ id: 'backend-python', keywords: ['python', 'backend', 'api'] });
    const frontend = template({ id: 'frontend', keywords: ['api', 'react'] });

    const mapping = mapGoalByTemplate(role('Python backend api developer'), [frontend, backend]);

    expect(mapping.templateId).toBe('backend-python');
  });

  it('breaks a tie in favour of the template of the same goal type', () => {
    const roleTemplate = template({ id: 'a-role', type: 'role', keywords: ['web'] });
    const stackTemplate = template({ id: 'b-stack', type: 'stack', keywords: ['web'] });

    const mapping = mapGoalByTemplate({ type: 'stack', text: 'web' }, [
      roleTemplate,
      stackTemplate,
    ]);

    expect(mapping.templateId).toBe('b-stack');
  });

  it('breaks a remaining tie in favour of the lowest template id', () => {
    const first = template({ id: 'a-web', keywords: ['web'] });
    const second = template({ id: 'b-web', keywords: ['web'] });

    const mapping = mapGoalByTemplate(role('web'), [second, first]);

    expect(mapping.templateId).toBe('a-web');
  });

  it('prefers a higher score over a matching goal type', () => {
    const stackWithOne = template({ id: 'a-stack', type: 'stack', keywords: ['web'] });
    const roleWithTwo = template({ id: 'b-role', type: 'role', keywords: ['web', 'api'] });

    const mapping = mapGoalByTemplate({ type: 'stack', text: 'web api' }, [
      stackWithOne,
      roleWithTwo,
    ]);

    expect(mapping.templateId).toBe('b-role');
  });

  it('answers no template and no targets when no keyword matches', () => {
    expect(mapGoalByTemplate(role('Pastry chef'), [template()])).toEqual(NO_MATCH);
  });

  it('answers no template and no targets when there are no templates', () => {
    expect(mapGoalByTemplate(role('AI engineer'), [])).toEqual(NO_MATCH);
  });
});
