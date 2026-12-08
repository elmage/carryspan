import { describe, expect, it } from 'vitest';

import { findDuplicates } from '../../src/domain/find-duplicates.ts';

const idOf = ({ id }: { readonly id: number }): number => id;

describe('findDuplicates', () => {
  it('returns each key that more than one item shares, with all its items, in first-seen order', () => {
    // Arrange
    const items = [
      { id: 3, name: 'a' },
      { id: 1, name: 'b' },
      { id: 2, name: 'c' },
      { id: 1, name: 'd' },
      { id: 3, name: 'e' },
      { id: 3, name: 'f' },
    ];

    // Act
    const duplicates = findDuplicates(items, idOf);

    // Assert
    expect(duplicates).toEqual([
      [
        3,
        [
          { id: 3, name: 'a' },
          { id: 3, name: 'e' },
          { id: 3, name: 'f' },
        ],
      ],
      [
        1,
        [
          { id: 1, name: 'b' },
          { id: 1, name: 'd' },
        ],
      ],
    ]);
  });

  it('returns nothing when every key is unique', () => {
    expect(findDuplicates([{ id: 1 }, { id: 2 }, { id: 3 }], idOf)).toEqual([]);
  });
});
