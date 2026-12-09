import { describe, expect, it } from 'vitest';

import { FALLBACK_REASONS, type FallbackReason } from '../../../src/domain/fallback-reasons.ts';
import type { GoalMappingResult } from '../../../web/src/lib/api.ts';
import {
  describeFallbackReason,
  describeGoalMapping,
} from '../../../web/src/lib/describe-goal-mapping.ts';

const TARGETS = [{ skillId: 1319, level: 3 }] as const;

const AGENT_ANSWER: GoalMappingResult = {
  templateId: 'ai-engineer-rag',
  rationale: 'The goal asks for RAG apps.',
  targets: [...TARGETS],
  source: 'agent',
};

const fallbackAnswer = (
  fallbackReason: FallbackReason,
  targets: GoalMappingResult['targets'] = [...TARGETS],
): GoalMappingResult => ({
  templateId: targets.length === 0 ? null : 'ai-engineer-rag',
  rationale: null,
  targets,
  source: 'fallback',
  fallbackReason,
});

describe('describeFallbackReason', () => {
  it.each(FALLBACK_REASONS)('gives %s a plain sentence, not the code', (reason) => {
    const text = describeFallbackReason(reason);

    expect(text).toMatch(/\S/);
    expect(text).not.toContain('_');
  });

  it.each<readonly [FallbackReason, RegExp]>([
    ['no_key', /no API key/i],
    ['timeout', /took too long/i],
    ['malformed', /cut off|broke the format/i],
    ['refusal', /declined/i],
    ['unknown_id', /does not exist/i],
    ['unavailable', /could not be reached/i],
    ['circuit_open', /paused/i],
    ['not_requested', /you switched the agent off/i],
  ])('says in words what happened for %s', (reason, expected) => {
    expect(describeFallbackReason(reason)).toMatch(expected);
  });

  it('gives every reason its own sentence', () => {
    const sentences = FALLBACK_REASONS.map(describeFallbackReason);

    expect(new Set(sentences).size).toBe(FALLBACK_REASONS.length);
  });
});

describe('describeGoalMapping', () => {
  it('labels an answer of the agent "agent", with its rationale and no reason', () => {
    expect(describeGoalMapping(AGENT_ANSWER)).toEqual({
      badge: 'agent',
      reasonText: null,
      rationale: 'The goal asks for RAG apps.',
      hasTargets: true,
    });
  });

  it('labels a keyword answer "fallback", with the reason in words and no rationale', () => {
    expect(describeGoalMapping(fallbackAnswer('timeout'))).toEqual({
      badge: 'fallback',
      reasonText: describeFallbackReason('timeout'),
      rationale: null,
      hasTargets: true,
    });
  });

  it('says there are no targets when no template matched', () => {
    expect(describeGoalMapping(fallbackAnswer('no_key', [])).hasTargets).toBe(false);
  });
});
