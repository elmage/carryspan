import { describe, expect, it } from 'vitest';

import {
  type LevelLookup,
  type LevelSpan,
  estimateHours,
  sumHours,
} from '../../src/domain/effort.ts';
import { type LevelOrNone, NO_LEVEL } from '../../src/domain/levels.ts';
import { buildSkillGraph } from '../../src/domain/skill-graph.ts';
import type { SkillId } from '../../src/domain/skill.ts';

const SQL = 92;
const POSTGRESQL = 14;
const MYSQL = 5;
const SQLITE = 277;
const DOCKER = 13;
const PYTHON = 75;

// SQL is a root with three children; Docker and Python are roots with none.
const GRAPH = buildSkillGraph(
  [
    { id: SQL, name: 'SQL', parent_id: null },
    { id: POSTGRESQL, name: 'PostgreSQL', parent_id: SQL },
    { id: MYSQL, name: 'MySQL', parent_id: SQL },
    { id: SQLITE, name: 'SQLite', parent_id: SQL },
    { id: DOCKER, name: 'Docker', parent_id: null },
    { id: PYTHON, name: 'Python', parent_id: null },
  ],
  { version: 1, prerequisites: [] },
);

// A profile seen as a lookup: a skill with no entry reads as level 0.
function profileLevels(entries: readonly (readonly [SkillId, LevelOrNone])[] = []): LevelLookup {
  const levels = new Map(entries);
  return (skillId) => levels.get(skillId) ?? NO_LEVEL;
}

function span(skillId: SkillId, fromLevel: LevelOrNone, toLevel: LevelSpan['toLevel']): LevelSpan {
  return { skillId, fromLevel, toLevel };
}

describe('estimateHours', () => {
  describe('with no transfer discount', () => {
    it.each([
      [0, 1, 8],
      [1, 2, 16],
      [2, 3, 32],
      [3, 4, 64],
      [0, 4, 120],
      [1, 3, 48],
    ] as const)('costs level %i to %i at %i hours', (fromLevel, toLevel, hours) => {
      expect(estimateHours(span(DOCKER, fromLevel, toLevel), profileLevels(), GRAPH)).toBe(hours);
    });

    it('gives a root nothing, however well other roots are known', () => {
      const levelOf = profileLevels([
        [PYTHON, 4],
        [SQL, 4],
      ]);

      expect(estimateHours(span(DOCKER, 0, 2), levelOf, GRAPH)).toBe(24);
    });
  });

  describe('the transfer discount', () => {
    it('takes 25% off when the parent is at level 2', () => {
      // Arrange
      const levelOf = profileLevels([[SQL, 2]]);

      // Act
      const hours = estimateHours(span(POSTGRESQL, 0, 4), levelOf, GRAPH);

      // Assert
      expect(hours).toBe(90);
    });

    it('gives nothing when the parent is only at level 1', () => {
      const levelOf = profileLevels([[SQL, 1]]);

      expect(estimateHours(span(POSTGRESQL, 0, 4), levelOf, GRAPH)).toBe(120);
    });

    it('takes 15% off when a sibling is at level 2', () => {
      const levelOf = profileLevels([[SQLITE, 2]]);

      expect(estimateHours(span(POSTGRESQL, 0, 4), levelOf, GRAPH)).toBe(102);
    });

    it('gives nothing when every sibling is only at level 1', () => {
      const levelOf = profileLevels([
        [MYSQL, 1],
        [SQLITE, 1],
      ]);

      expect(estimateHours(span(POSTGRESQL, 0, 4), levelOf, GRAPH)).toBe(120);
    });

    it('takes the parent discount over a sibling one and never stacks them', () => {
      const levelOf = profileLevels([
        [SQL, 2],
        [MYSQL, 4],
      ]);

      expect(estimateHours(span(POSTGRESQL, 0, 4), levelOf, GRAPH)).toBe(90);
    });
  });

  // 0 to 2 is the case that tells the two apart: rounded per step it would be 7 + 14 = 21.
  describe('rounding, once per skill and half up', () => {
    it.each([
      ['13.6 up to 14', 1, 2, 14],
      ['20.4 down to 20', 0, 2, 20],
      ['47.6 up to 48', 0, 3, 48],
    ] as const)('rounds %s', (_name, fromLevel, toLevel, hours) => {
      const levelOf = profileLevels([[MYSQL, 3]]);

      expect(estimateHours(span(POSTGRESQL, fromLevel, toLevel), levelOf, GRAPH)).toBe(hours);
    });
  });
});

describe('sumHours', () => {
  it('adds the hours of the steps', () => {
    expect(sumHours([{ hours: 8 }, { hours: 16 }, { hours: 14 }])).toBe(38);
  });

  it('is 0 for no steps', () => {
    expect(sumHours([])).toBe(0);
  });
});
