import type { TargetEntry } from './gap-form.ts';

// Section 2 holds a skill once. The service already refuses an agent reply that repeats a skill,
// so this is a guard at the boundary: a repeat in any answer keeps its first level and never
// reaches the list. Each entry is copied, so the list the user edits shares nothing with the answer.
export function toTargetEntries(targets: readonly TargetEntry[]): readonly TargetEntry[] {
  return targets
    .filter(
      ({ skillId }, index) => targets.findIndex((other) => other.skillId === skillId) === index,
    )
    .map(({ skillId, level }) => ({ skillId, level }));
}
