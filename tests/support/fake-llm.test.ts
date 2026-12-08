import { describe, expect, it } from 'vitest';

import { FULLSTACK_TYPESCRIPT_MAPPING } from './agent-fixtures.ts';
import { createFakeLlm } from './fake-llm.ts';

describe('createFakeLlm', () => {
  it('answers every call the same way when it is given one behavior', async () => {
    const llm = createFakeLlm({ failure: 'timeout' });

    const results = [await llm.mapGoal('first'), await llm.mapGoal('second')];

    expect(results.map(({ ok }) => ok)).toEqual([false, false]);
  });

  it('answers the calls in the order of its behaviors, and repeats the last one', async () => {
    const llm = createFakeLlm({ failure: 'timeout' }, { mapping: FULLSTACK_TYPESCRIPT_MAPPING });

    const results = [
      await llm.mapGoal('first'),
      await llm.mapGoal('second'),
      await llm.mapGoal('third'),
    ];

    expect(results.map(({ ok }) => ok)).toEqual([false, true, true]);
    expect(llm.goalTexts).toEqual(['first', 'second', 'third']);
  });

  it('records the fault each call asked for, and undefined for a call that asked for none', async () => {
    const llm = createFakeLlm({ mapping: FULLSTACK_TYPESCRIPT_MAPPING });

    await llm.mapGoal('first');
    await llm.mapGoal('second', 'refusal');

    expect(llm.faults).toEqual([undefined, 'refusal']);
  });

  it('rejects when a behavior says it throws', async () => {
    const thrown = new Error('the port is broken');
    const llm = createFakeLlm({ mapping: FULLSTACK_TYPESCRIPT_MAPPING }, { throws: thrown });

    await llm.mapGoal('first');

    await expect(llm.mapGoal('second')).rejects.toBe(thrown);
  });
});
