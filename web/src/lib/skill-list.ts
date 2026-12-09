import type { FormResult } from './form-result.ts';

interface HasSkillId {
  readonly skillId: number;
}

const ALREADY_LISTED_PROBLEM = 'That skill is already in the list.';

// The value of a skill picker before anything is chosen. No skill has id 0 (ids are positive).
export const NO_SKILL_CHOSEN = 0;

// The one sentence for a skill id or level that no picker should be able to produce.
export const SKILL_AND_LEVEL_PROBLEM = 'Choose a skill and a level from 1 to 4.';

// The profile and the goal each hold a skill once (the API refuses a repeat), so the form
// refuses it first instead of waiting for a 400.
export function addSkill<Item extends HasSkillId>(
  items: readonly Item[],
  item: Item,
): FormResult<readonly Item[]> {
  if (items.some(({ skillId }) => skillId === item.skillId)) {
    return { ok: false, problems: [ALREADY_LISTED_PROBLEM] };
  }
  return { ok: true, value: [...items, item] };
}

export function removeSkill<Item extends HasSkillId>(
  items: readonly Item[],
  skillId: number,
): readonly Item[] {
  return items.filter((item) => item.skillId !== skillId);
}
