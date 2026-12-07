import { describe, expect, it } from 'vitest';

import { InvalidGoalTemplatesError } from '../../src/domain/errors.ts';
import {
  compareTemplateIds,
  parseGoalTemplatesFile,
} from '../../src/domain/goal-templates-file.ts';
import type { SkillId } from '../../src/domain/skill.ts';

const AI = 1336;
const RAG = 1319;
const PYTHON = 75;
const KNOWN_IDS: ReadonlySet<SkillId> = new Set([AI, RAG, PYTHON]);
const UNKNOWN_ID = 999;

function target(skillId: unknown, level: unknown): Record<string, unknown> {
  return { skillId, level };
}

function template(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'ai-engineer-rag',
    name: 'AI engineer building RAG apps',
    type: 'role',
    keywords: ['ai', 'rag'],
    targets: [target(AI, 1), target(RAG, 3)],
    ...overrides,
  };
}

function templatesFile(...templates: readonly unknown[]): unknown {
  return { version: 1, templates };
}

function issuesFrom(input: unknown): readonly string[] {
  try {
    parseGoalTemplatesFile(input, KNOWN_IDS);
  } catch (error: unknown) {
    if (error instanceof InvalidGoalTemplatesError) return error.issues;
    throw error;
  }
  throw new Error('expected parseGoalTemplatesFile to throw');
}

describe('parseGoalTemplatesFile', () => {
  it('reads a template with its targets in file order and its keywords as written', () => {
    // Arrange
    const input = templatesFile(template({ keywords: ['Node.js', 'RAG'] }));

    // Act
    const templates = parseGoalTemplatesFile(input, KNOWN_IDS);

    // Assert
    expect(templates).toEqual([
      {
        id: 'ai-engineer-rag',
        name: 'AI engineer building RAG apps',
        type: 'role',
        keywords: ['Node.js', 'RAG'],
        targets: [
          { skillId: AI, level: 1 },
          { skillId: RAG, level: 3 },
        ],
      },
    ]);
  });

  it('returns the templates ascending by id, whatever the order in the file', () => {
    const input = templatesFile(
      template({ id: 'devops-cloud' }),
      template({ id: 'ai-engineer-rag' }),
      template({ id: 'backend-python' }),
    );

    const templates = parseGoalTemplatesFile(input, KNOWN_IDS);

    expect(templates.map(({ id }) => id)).toEqual([
      'ai-engineer-rag',
      'backend-python',
      'devops-cloud',
    ]);
  });

  it.each([
    // The colon ends the path, so a bare `goalTemplates` cannot match the start of every message.
    ['null', null, 'goalTemplates: '],
    ['another version', { version: 2, templates: [template()] }, 'goalTemplates.version'],
    ['a missing templates list', { version: 1 }, 'goalTemplates.templates'],
    ['an empty templates list', templatesFile(), 'goalTemplates.templates'],
    [
      'a key it does not know at the top',
      { ...(templatesFile(template()) as object), extra: 1 },
      'extra',
    ],
    ['a key it does not know in a template', templatesFile(template({ colour: 'red' })), 'colour'],
    [
      'an id that is not kebab-case',
      templatesFile(template({ id: 'AI Engineer' })),
      'templates[0].id',
    ],
    ['an empty name', templatesFile(template({ name: '  ' })), 'templates[0].name'],
    ['a goal type it does not know', templatesFile(template({ type: 'job' })), 'templates[0].type'],
    ['an empty keywords list', templatesFile(template({ keywords: [] })), 'templates[0].keywords'],
    ['a keyword that is not a string', templatesFile(template({ keywords: [7] })), 'keywords[0]'],
    ['an empty targets list', templatesFile(template({ targets: [] })), 'templates[0].targets'],
    [
      'a string skillId',
      templatesFile(template({ targets: [target('1336', 1)] })),
      'targets[0].skillId',
    ],
    ['a level of 0', templatesFile(template({ targets: [target(AI, 0)] })), 'targets[0].level'],
    ['a level of 5', templatesFile(template({ targets: [target(AI, 5)] })), 'targets[0].level'],
    ['a mistyped key', templatesFile(template({ targets: [{ skillId: AI, levl: 1 }] })), 'levl'],
  ])('rejects %s', (_name, input, fragment) => {
    const issues = issuesFrom(input);

    expect(issues).toContainEqual(expect.stringContaining(fragment));
  });

  it('reports only the shape problems when the shape is wrong, not the other checks', () => {
    // The first template is well formed but names an unknown skill, which a well-formed file
    // would report.
    const issues = issuesFrom(
      templatesFile(
        template({ targets: [target(UNKNOWN_ID, 1)] }),
        template({ id: 'backend-python', name: '' }),
      ),
    );

    expect(issues).toEqual([expect.stringContaining('goalTemplates.templates[1].name: ')]);
  });

  it('rejects a target for a skill that is not in skills.json', () => {
    const issues = issuesFrom(
      templatesFile(template({ targets: [target(AI, 1), target(UNKNOWN_ID, 2)] })),
    );

    expect(issues).toEqual([
      'goalTemplates.templates[0].targets[1].skillId names skill 999, which is not in skills.json',
    ]);
  });

  it('rejects two templates with one id', () => {
    const issues = issuesFrom(templatesFile(template(), template({ name: 'Another name' })));

    expect(issues).toEqual(['template ai-engineer-rag has more than one entry']);
  });

  it('rejects a skill listed twice in one template', () => {
    const issues = issuesFrom(
      templatesFile(template({ targets: [target(RAG, 2), target(AI, 1), target(RAG, 3)] })),
    );

    expect(issues).toEqual([
      `template ai-engineer-rag targets skill ${String(RAG)} more than once`,
    ]);
  });

  it.each(['', '  ', '+-/'])(
    'rejects the keyword %j, which has no letters or digits',
    (keyword) => {
      const issues = issuesFrom(templatesFile(template({ keywords: ['ai', keyword] })));

      expect(issues).toEqual([
        `template ai-engineer-rag has a keyword with no letters or digits: ${JSON.stringify(keyword)}`,
      ]);
    },
  );

  it('rejects two keywords that read the same once normalized', () => {
    const issues = issuesFrom(templatesFile(template({ keywords: ['Node.js', 'ai', 'node js'] })));

    expect(issues).toEqual(['template ai-engineer-rag lists the keyword "node js" more than once']);
  });

  it('accepts one keyword in two templates', () => {
    const input = templatesFile(template(), template({ id: 'backend-python' }));

    expect(parseGoalTemplatesFile(input, KNOWN_IDS)).toHaveLength(2);
  });

  it('reports problems of different kinds together, grouped by kind', () => {
    const issues = issuesFrom(
      templatesFile(
        template({ targets: [target(UNKNOWN_ID, 1)], keywords: ['ai', 'AI'] }),
        template({ targets: [target(AI, 1), target(AI, 2)] }),
      ),
    );

    expect(issues).toEqual([
      'goalTemplates.templates[0].targets[0].skillId names skill 999, which is not in skills.json',
      'template ai-engineer-rag has more than one entry',
      `template ai-engineer-rag targets skill ${String(AI)} more than once`,
      'template ai-engineer-rag lists the keyword "ai" more than once',
    ]);
  });

  it('puts the issues in the message and the class name on the error', () => {
    const run = (): unknown =>
      parseGoalTemplatesFile(templatesFile(template({ keywords: ['ai', 'AI'] })), KNOWN_IDS);

    expect(run).toThrow(InvalidGoalTemplatesError);
    expect(run).toThrow(
      'Invalid goal templates: template ai-engineer-rag lists the keyword "ai" more than once',
    );
    expect(run).toThrow(expect.objectContaining({ name: 'InvalidGoalTemplatesError' }));
  });
});

describe('compareTemplateIds', () => {
  it.each([
    ['an id before another', 'a-web', 'b-web', -1],
    ['an id after another', 'b-web', 'a-web', 1],
    ['a prefix before the longer id', 'web', 'web-api', -1],
    ['two equal ids', 'web', 'web', 0],
  ])('reads %s', (_name, first, second, expected) => {
    expect(Math.sign(compareTemplateIds({ id: first }, { id: second }))).toBe(expected);
  });
});
