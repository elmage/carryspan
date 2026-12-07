import { type Level, type LevelOrNone, levelSchema } from './levels.ts';
import type { SkillGraph } from './skill-graph.ts';
import type { SkillId } from './skill.ts';

// Editorial estimates, not measurements (docs/domain.md section 5). They live here so they
// change in one place.
// The hours to reach each level from the one below it.
export const STEP_HOURS_BY_LEVEL = { 1: 8, 2: 16, 3: 32, 4: 64 } as const satisfies Record<
  Level,
  number
>;
export const PARENT_DISCOUNT_PERCENT = 25;
export const SIBLING_DISCOUNT_PERCENT = 15;
// A parent or sibling must be known at least this well to make the skill cheaper to learn.
export const TRANSFER_MINIMUM_LEVEL = 2;
// A gap over this many hours gets the large-plan warning.
export const LARGE_PLAN_HOURS = 250;

const NO_DISCOUNT_PERCENT = 0;
const WHOLE_PERCENT = 100;
const LEVELS = [...levelSchema.values];

export interface LevelSpan {
  readonly skillId: SkillId;
  readonly fromLevel: LevelOrNone;
  readonly toLevel: Level;
}

// The profile's current level of a skill, 0 when it has no row.
export type LevelLookup = (skillId: SkillId) => LevelOrNone;

// Integer arithmetic, rounded half up once for the whole span: rounding each step would let
// the small errors add up.
export function estimateHours(span: LevelSpan, levelOf: LevelLookup, graph: SkillGraph): number {
  const fullHours = LEVELS.filter(
    (level) => level > span.fromLevel && level <= span.toLevel,
  ).reduce((sum, level) => sum + STEP_HOURS_BY_LEVEL[level], 0);
  const keptPercent = WHOLE_PERCENT - transferDiscountPercent(span.skillId, levelOf, graph);
  return Math.floor((fullHours * keptPercent + WHOLE_PERCENT / 2) / WHOLE_PERCENT);
}

// The best single source wins; discounts never stack. Only current profile levels count, never
// levels the plan will reach, so a replan picks up a new discount once a step is done.
function transferDiscountPercent(
  skillId: SkillId,
  levelOf: LevelLookup,
  graph: SkillGraph,
): number {
  const parent = graph.getParent(skillId);
  // A root has no parent, and no siblings either (docs/domain.md section 2).
  if (parent === null) return NO_DISCOUNT_PERCENT;
  if (levelOf(parent.id) >= TRANSFER_MINIMUM_LEVEL) return PARENT_DISCOUNT_PERCENT;
  const knowsASibling = graph
    .getChildren(parent.id)
    .some(({ id }) => id !== skillId && levelOf(id) >= TRANSFER_MINIMUM_LEVEL);
  return knowsASibling ? SIBLING_DISCOUNT_PERCENT : NO_DISCOUNT_PERCENT;
}

// The total of a gap or a path, which is what the large-plan warning and the path report.
export function sumHours(steps: readonly { readonly hours: number }[]): number {
  return steps.reduce((sum, { hours }) => sum + hours, 0);
}
