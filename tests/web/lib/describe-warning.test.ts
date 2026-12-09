import { describe, expect, it } from 'vitest';

import { createWarning } from '../../../src/domain/plan-warning.ts';
import { describeWarning } from '../../../web/src/lib/describe-warning.ts';

const NAMES = new Map([
  [1319, 'RAG'],
  [559, 'Prompt Engineering'],
  [13, 'Docker'],
]);
const nameOf = (skillId: number): string => NAMES.get(skillId) ?? `skill ${String(skillId)}`;

describe('describeWarning', () => {
  it('says why a prerequisite joined the plan', () => {
    expect(describeWarning(createWarning('prerequisite-added', [559]), nameOf)).toEqual({
      severity: 'info',
      label: 'Note',
      text: 'Prompt Engineering was added: a skill you are targeting needs it first.',
    });
  });

  it('says a target is planned above the level the user chose', () => {
    expect(describeWarning(createWarning('target-raised', [559]), nameOf)).toEqual({
      severity: 'info',
      label: 'Note',
      text: 'Prompt Engineering is planned above the level you chose, because a skill you are targeting needs it.',
    });
  });

  it('names the kept skill first and the excluded one second', () => {
    expect(describeWarning(createWarning('excluded-prerequisite', [1319, 13]), nameOf)).toEqual({
      severity: 'warning',
      label: 'Warning',
      text: 'RAG normally needs Docker first, but you excluded it, so the plan leaves it out.',
    });
  });

  it('says the wider family of a skill is not known yet', () => {
    expect(describeWarning(createWarning('family-not-known', [1319]), nameOf)).toEqual({
      severity: 'info',
      label: 'Note',
      text: 'You have no level yet in the wider family of RAG. Learning that first usually helps.',
    });
  });

  it('says the plan is large', () => {
    expect(describeWarning(createWarning('large-plan'), nameOf)).toEqual({
      severity: 'warning',
      label: 'Warning',
      text: 'This plan is large. Fewer targets would shorten it.',
    });
  });

  it('says the goal is already met', () => {
    expect(describeWarning(createWarning('goal-already-met'), nameOf)).toEqual({
      severity: 'info',
      label: 'Note',
      text: 'Your profile already meets every target, so there is nothing left to learn for this goal.',
    });
  });

  it('uses the name the lookup gives for an id it does not know', () => {
    expect(describeWarning(createWarning('prerequisite-added', [999]), nameOf).text).toMatch(
      /^skill 999 was added/,
    );
  });
});
