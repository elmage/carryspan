import { describe, expect, it } from 'vitest';

import {
  type TargetEntry,
  buildGoalSkills,
  parseTarget,
  withExclusion,
} from '../../../web/src/lib/gap-form.ts';

const RAG: TargetEntry = { skillId: 1319, level: 3 };
const PYTHON: TargetEntry = { skillId: 75, level: 2 };

describe('parseTarget', () => {
  it('turns the picked skill and level into a target', () => {
    expect(parseTarget({ skillId: 1319, level: 3 })).toEqual({ ok: true, value: RAG });
  });

  it.each([
    { skillId: 0, level: 3 },
    { skillId: 1319, level: 0 },
    { skillId: 1319, level: 5 },
    { skillId: 1319, level: 2.5 },
  ])('refuses the pick %j, which no picker should produce', (pick) => {
    expect(parseTarget(pick)).toEqual({
      ok: false,
      problems: ['Choose a skill and a level from 1 to 4.'],
    });
  });
});

describe('withExclusion', () => {
  it('adds a ticked skill and leaves the old list alone', () => {
    const before = [13];

    expect(withExclusion(before, 559, true)).toEqual([13, 559]);
    expect(before).toEqual([13]);
  });

  it('does not list a skill twice when it is ticked again', () => {
    expect(withExclusion([13, 559], 13, true)).toEqual([13, 559]);
  });

  it('removes an unticked skill and leaves the old list alone', () => {
    const before = [13, 559];

    expect(withExclusion(before, 13, false)).toEqual([559]);
    expect(before).toEqual([13, 559]);
  });

  it('leaves the list as it is when an unticked skill was not in it', () => {
    expect(withExclusion([13], 559, false)).toEqual([13]);
  });
});

describe('buildGoalSkills', () => {
  it('builds the request from the targets and the excluded skills', () => {
    expect(buildGoalSkills([RAG, PYTHON], [13])).toEqual({
      ok: true,
      value: { targets: [RAG, PYTHON], excludedSkillIds: [13] },
    });
  });

  it('sends the excluded ids in ascending order, whatever order they were ticked in', () => {
    const result = buildGoalSkills([RAG], [559, 13, 377]);

    expect(result).toEqual({
      ok: true,
      value: { targets: [RAG], excludedSkillIds: [13, 377, 559] },
    });
  });

  it('accepts no exclusions', () => {
    expect(buildGoalSkills([RAG], [])).toEqual({
      ok: true,
      value: { targets: [RAG], excludedSkillIds: [] },
    });
  });

  it('asks for at least one target, since an empty goal has nothing to analyze', () => {
    expect(buildGoalSkills([], [13])).toEqual({
      ok: false,
      problems: ['Pick at least one target skill.'],
    });
  });

  it('keeps a target that is also excluded: the API lets the exclusion win and says so', () => {
    expect(buildGoalSkills([RAG], [1319])).toEqual({
      ok: true,
      value: { targets: [RAG], excludedSkillIds: [1319] },
    });
  });

  it('leaves the lists it was given alone', () => {
    const excluded = [559, 13];

    buildGoalSkills([RAG], excluded);

    expect(excluded).toEqual([559, 13]);
  });
});
