import { describe, expect, it } from 'vitest';

import { InvalidOverlayError } from '../../src/domain/errors.ts';
import { parseOverlayFile } from '../../src/domain/overlay-file.ts';
import type { SkillId } from '../../src/domain/skill.ts';

const KNOWN_IDS: ReadonlySet<SkillId> = new Set([1, 2, 3, 558, 559, 1319]);
const UNKNOWN_ID = 999;

function requirement(skillId: unknown, minimumLevel: unknown): Record<string, unknown> {
  return { skillId, minimumLevel };
}

function entry(skillId: unknown, requires: unknown): Record<string, unknown> {
  return { skillId, requires };
}

function overlay(...entries: readonly unknown[]): unknown {
  return { version: 1, prerequisites: entries };
}

function issuesFrom(input: unknown): readonly string[] {
  try {
    parseOverlayFile(input, KNOWN_IDS);
  } catch (error: unknown) {
    if (error instanceof InvalidOverlayError) return error.issues;
    throw error;
  }
  throw new Error('expected parseOverlayFile to throw');
}

describe('parseOverlayFile', () => {
  it('builds the prerequisites of the example in docs/domain.md, ascending by skill id', () => {
    // Arrange
    const input = overlay(entry(1319, [requirement(559, 2), requirement(558, 2)]));

    // Act
    const prerequisites = parseOverlayFile(input, KNOWN_IDS);

    // Assert
    expect(prerequisites.get(1319)).toEqual([
      { skillId: 558, minimumLevel: 2 },
      { skillId: 559, minimumLevel: 2 },
    ]);
  });

  it('accepts an overlay with no entries', () => {
    expect(parseOverlayFile(overlay(), KNOWN_IDS).size).toBe(0);
  });

  it('leaves a skill without an entry out of the result', () => {
    const prerequisites = parseOverlayFile(overlay(entry(1319, [requirement(558, 1)])), KNOWN_IDS);

    expect(prerequisites.has(558)).toBe(false);
  });

  it.each([
    // The colon ends the path, so a bare `overlay` cannot match the start of every message.
    ['null', null, 'overlay: '],
    ['another version', { version: 2, prerequisites: [] }, 'overlay.version'],
    ['a missing prerequisites list', { version: 1 }, 'overlay.prerequisites'],
    ['a key it does not know at the top', { version: 1, prerequisites: [], extra: 1 }, 'extra'],
    ['a string skillId', overlay(entry('1319', [requirement(558, 1)])), 'prerequisites[0].skillId'],
    ['an empty requires list', overlay(entry(1319, [])), 'prerequisites[0].requires'],
    [
      'a minimumLevel of 0',
      overlay(entry(1319, [requirement(558, 0)])),
      'requires[0].minimumLevel',
    ],
    [
      'a minimumLevel of 5',
      overlay(entry(1319, [requirement(558, 5)])),
      'requires[0].minimumLevel',
    ],
    [
      'a fractional minimumLevel',
      overlay(entry(1319, [requirement(558, 2.5)])),
      'requires[0].minimumLevel',
    ],
    [
      'a string minimumLevel',
      overlay(entry(1319, [requirement(558, '2')])),
      'requires[0].minimumLevel',
    ],
    ['a mistyped key', overlay(entry(1319, [{ skillId: 558, minimunLevel: 2 }])), 'minimunLevel'],
  ])('rejects %s', (_name, input, fragment) => {
    const issues = issuesFrom(input);

    expect(issues).toContainEqual(expect.stringContaining(fragment));
  });

  it('reports only the shape problems when the shape is wrong, not the other checks', () => {
    // The first entry is well formed but requires itself, which a well-formed file would report.
    const issues = issuesFrom(
      overlay(entry(1, [requirement(1, 1)]), entry('2', [requirement(558, 0)])),
    );

    expect(issues).toEqual([
      expect.stringContaining('overlay.prerequisites[1].skillId: '),
      expect.stringContaining('overlay.prerequisites[1].requires[0].minimumLevel: '),
    ]);
  });

  it('rejects an entry for a skill that is not in skills.json', () => {
    const issues = issuesFrom(overlay(entry(UNKNOWN_ID, [requirement(558, 1)])));

    expect(issues).toEqual([
      'overlay.prerequisites[0].skillId names skill 999, which is not in skills.json',
    ]);
  });

  it('rejects a requirement for a skill that is not in skills.json', () => {
    const issues = issuesFrom(
      overlay(entry(1319, [requirement(558, 1), requirement(UNKNOWN_ID, 1)])),
    );

    expect(issues).toEqual([
      'overlay.prerequisites[0].requires[1].skillId names skill 999, which is not in skills.json',
    ]);
  });

  it('rejects a skill that requires itself', () => {
    const issues = issuesFrom(overlay(entry(1319, [requirement(1319, 2)])));

    expect(issues).toEqual(['skill 1319 requires itself']);
  });

  it('rejects two entries for one skill', () => {
    const issues = issuesFrom(
      overlay(entry(1319, [requirement(558, 1)]), entry(1319, [requirement(559, 1)])),
    );

    expect(issues).toEqual(['skill 1319 has more than one entry']);
  });

  it('still finds a cycle that runs through the middle one of three entries for a skill', () => {
    // The cycle 1 -> 3 -> 1 uses the second entry of skill 1. Reading only the first or only
    // the last entry per skill would miss it, so the entries have to be merged.
    const issues = issuesFrom(
      overlay(
        entry(1, [requirement(2, 1)]),
        entry(1, [requirement(3, 1)]),
        entry(1, [requirement(558, 1)]),
        entry(3, [requirement(1, 1)]),
      ),
    );

    expect(issues).toEqual(['skill 1 has more than one entry', 'prerequisite cycle: 1 -> 3 -> 1']);
  });

  it('rejects the same requirement twice in one entry', () => {
    const issues = issuesFrom(overlay(entry(1319, [requirement(558, 1), requirement(558, 2)])));

    expect(issues).toEqual(['skill 1319 requires skill 558 more than once']);
  });

  it('names a two-skill cycle across entries', () => {
    const issues = issuesFrom(
      overlay(entry(1, [requirement(2, 1)]), entry(2, [requirement(1, 1)])),
    );

    expect(issues).toEqual(['prerequisite cycle: 1 -> 2 -> 1']);
  });

  it('names a three-skill cycle across entries', () => {
    const issues = issuesFrom(
      overlay(
        entry(1, [requirement(2, 1)]),
        entry(2, [requirement(3, 1)]),
        entry(3, [requirement(1, 1)]),
      ),
    );

    expect(issues).toEqual(['prerequisite cycle: 1 -> 2 -> 3 -> 1']);
  });

  it('accepts two skills that share a prerequisite', () => {
    const input = overlay(
      entry(1, [requirement(2, 1), requirement(3, 1)]),
      entry(2, [requirement(558, 1)]),
      entry(3, [requirement(558, 1)]),
    );

    const prerequisites = parseOverlayFile(input, KNOWN_IDS);

    expect(prerequisites.get(2)).toEqual([{ skillId: 558, minimumLevel: 1 }]);
    expect(prerequisites.get(3)).toEqual([{ skillId: 558, minimumLevel: 1 }]);
  });

  it('reports problems of different kinds together, grouped by kind', () => {
    const issues = issuesFrom(
      overlay(entry(UNKNOWN_ID, [requirement(558, 1)]), entry(1319, [requirement(1319, 2)])),
    );

    expect(issues).toEqual([
      'overlay.prerequisites[0].skillId names skill 999, which is not in skills.json',
      'skill 1319 requires itself',
    ]);
  });

  it('puts the issues in the message and the class name on the error', () => {
    const run = (): unknown =>
      parseOverlayFile(overlay(entry(1319, [requirement(1319, 2)])), KNOWN_IDS);

    expect(run).toThrow(InvalidOverlayError);
    expect(run).toThrow('Invalid skill overlay: skill 1319 requires itself');
    expect(run).toThrow(expect.objectContaining({ name: 'InvalidOverlayError' }));
  });
});
