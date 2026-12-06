import { describe, expect, it } from 'vitest';

import { InvalidSkillGraphError } from '../../src/domain/errors.ts';
import { parseSkillsFile } from '../../src/domain/skills-file.ts';

interface RawSkill {
  readonly id: unknown;
  readonly name: unknown;
  readonly parent_id: unknown;
}

function rawSkill(id: number, name: string, parentId: number | null): RawSkill {
  return { id, name, parent_id: parentId };
}

function issuesFrom(input: unknown): readonly string[] {
  try {
    parseSkillsFile(input);
  } catch (error: unknown) {
    if (error instanceof InvalidSkillGraphError) return error.issues;
    throw error;
  }
  throw new Error('expected parseSkillsFile to throw');
}

describe('parseSkillsFile', () => {
  it('maps parent_id to parentId and keeps the order of the file', () => {
    // Arrange
    const input = [rawSkill(14, 'PostgreSQL', 92), rawSkill(92, 'SQL', null)];

    // Act
    const skills = parseSkillsFile(input);

    // Assert
    expect(skills).toEqual([
      { id: 14, name: 'PostgreSQL', parentId: 92 },
      { id: 92, name: 'SQL', parentId: null },
    ]);
  });

  it('drops keys it does not know, because the file belongs to the kit', () => {
    const skills = parseSkillsFile([{ ...rawSkill(7, 'JavaScript', null), popularity: 0.9 }]);

    expect(skills).toEqual([{ id: 7, name: 'JavaScript', parentId: null }]);
  });

  it('assumes nothing about depth', () => {
    const chain = [
      rawSkill(1, 'a', null),
      rawSkill(2, 'b', 1),
      rawSkill(3, 'c', 2),
      rawSkill(4, 'd', 3),
      rawSkill(5, 'e', 4),
    ];

    expect(parseSkillsFile(chain)).toHaveLength(5);
  });

  it.each([
    ['null', null, 'skills'],
    ['an object instead of a list', {}, 'skills'],
    ['an empty list', [], 'skills'],
    ['a missing name', [{ id: 1, parent_id: null }], 'skills[0].name'],
    ['an empty name', [rawSkill(1, '', null)], 'skills[0].name'],
    ['a fractional id', [rawSkill(1.5, 'a', null)], 'skills[0].id'],
    ['a zero id', [rawSkill(0, 'a', null)], 'skills[0].id'],
    ['a string id', [{ id: '1', name: 'a', parent_id: null }], 'skills[0].id'],
    ['a missing parent_id', [{ id: 1, name: 'a' }], 'skills[0].parent_id'],
    ['a string parent_id', [{ id: 1, name: 'a', parent_id: '2' }], 'skills[0].parent_id'],
  ])('rejects %s', (_name, input, path) => {
    const issues = issuesFrom(input);

    // The colon ends the path, so `skills[0].id` cannot match a longer field name.
    expect(issues).toEqual([expect.stringContaining(`${path}: `)]);
  });

  it('reports a shape problem in every bad row', () => {
    const issues = issuesFrom([rawSkill(0, 'a', null), rawSkill(1.5, 'b', null)]);

    expect(issues).toEqual([
      expect.stringContaining('skills[0].id: '),
      expect.stringContaining('skills[1].id: '),
    ]);
  });

  it('reports only the shape problem when a row is malformed, not the graph checks', () => {
    // The second row repeats id 1, which would be a duplicate in a well-formed file.
    const issues = issuesFrom([{ id: 1, name: 'a' }, rawSkill(1, 'b', null)]);

    expect(issues).toEqual([expect.stringContaining('skills[0].parent_id: ')]);
  });

  it('rejects a duplicate id and names it with the skills that share it', () => {
    const issues = issuesFrom([rawSkill(7, 'JavaScript', null), rawSkill(7, 'Script', null)]);

    expect(issues).toEqual(['duplicate skill id 7 (JavaScript, Script)']);
  });

  it('reports an id used three times once', () => {
    const issues = issuesFrom([
      rawSkill(7, 'a', null),
      rawSkill(7, 'b', null),
      rawSkill(7, 'c', null),
    ]);

    expect(issues).toEqual(['duplicate skill id 7 (a, b, c)']);
  });

  it('rejects a parent that is not in the file and names the child, its name and the parent', () => {
    const issues = issuesFrom([rawSkill(14, 'PostgreSQL', 92)]);

    expect(issues).toEqual(['skill 14 (PostgreSQL) names parent 92, which is not in the file']);
  });

  it('rejects a skill that is its own parent', () => {
    const issues = issuesFrom([rawSkill(5, 'a', 5)]);

    expect(issues).toEqual(['parent cycle: 5 -> 5']);
  });

  it('names a two-skill parent cycle', () => {
    const issues = issuesFrom([rawSkill(1, 'a', 2), rawSkill(2, 'b', 1)]);

    expect(issues).toEqual(['parent cycle: 1 -> 2 -> 1']);
  });

  it('names a three-skill parent cycle', () => {
    const issues = issuesFrom([rawSkill(1, 'a', 2), rawSkill(2, 'b', 3), rawSkill(3, 'c', 1)]);

    expect(issues).toEqual(['parent cycle: 1 -> 2 -> 3 -> 1']);
  });

  it('finds a cycle that sits beside a healthy tree', () => {
    const issues = issuesFrom([
      rawSkill(1, 'root', null),
      rawSkill(2, 'child', 1),
      rawSkill(8, 'x', 9),
      rawSkill(9, 'y', 8),
    ]);

    expect(issues).toEqual(['parent cycle: 8 -> 9 -> 8']);
  });

  it('names only the first of several parent cycles', () => {
    const issues = issuesFrom([
      rawSkill(1, 'a', 2),
      rawSkill(2, 'b', 1),
      rawSkill(8, 'x', 9),
      rawSkill(9, 'y', 8),
    ]);

    expect(issues).toEqual(['parent cycle: 1 -> 2 -> 1']);
  });

  it('reports duplicates, then missing parents, then the cycle, whatever the file order', () => {
    // The missing parent comes first in the file and the cycle last; the issues are grouped by kind.
    const issues = issuesFrom([
      rawSkill(2, 'c', 99),
      rawSkill(1, 'a', null),
      rawSkill(1, 'b', null),
      rawSkill(8, 'x', 9),
      rawSkill(9, 'y', 8),
    ]);

    expect(issues).toEqual([
      'duplicate skill id 1 (a, b)',
      'skill 2 (c) names parent 99, which is not in the file',
      'parent cycle: 8 -> 9 -> 8',
    ]);
  });

  it('puts the issues in the message and the class name on the error', () => {
    const run = (): unknown => parseSkillsFile([rawSkill(7, 'a', null), rawSkill(7, 'b', null)]);

    expect(run).toThrow(InvalidSkillGraphError);
    expect(run).toThrow('Invalid skill graph: duplicate skill id 7 (a, b)');
    expect(run).toThrow(expect.objectContaining({ name: 'InvalidSkillGraphError' }));
  });
});
