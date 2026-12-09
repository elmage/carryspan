import { LEVEL_NAMES, type Level } from '../../../src/domain/levels.ts';

export function describeYears(years: number): string {
  return `${String(years)} ${years === 1 ? 'year' : 'years'}`;
}

// The name for the words and the number for the scale: "advanced (3)".
export function describeLevel(level: Level): string {
  return `${LEVEL_NAMES[level]} (${String(level)})`;
}
