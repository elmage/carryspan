import { describe, expect, it } from 'vitest';

import { normalizeText } from '../../src/domain/normalize-text.ts';

describe('normalizeText', () => {
  it.each([
    ['lowercases letters', 'AI Engineer', 'ai engineer'],
    ['turns punctuation into one space', 'Node.js', 'node js'],
    ['turns a slash into a space', 'CI/CD', 'ci cd'],
    ['collapses runs and trims the ends', '  AI,  engineer!!  ', 'ai engineer'],
    ['keeps digits', 'Web3 dev', 'web3 dev'],
    ['reads text made of symbols only as empty', '+-/ ..', ''],
    ['reads an empty string as empty', '', ''],
  ])('%s', (_name, text, expected) => {
    expect(normalizeText(text)).toBe(expected);
  });
});
