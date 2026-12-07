import type { GapStep } from './gap-analysis.ts';
import { LEVEL_DESCRIPTIONS, LEVEL_NAMES, NO_LEVEL } from './levels.ts';
import type { SkillGraph } from './skill-graph.ts';

// "A", "A and B", "A, B and C": the form of the examples in docs/domain.md, without the comma
// before the last name that en-US would add.
const NAME_LIST = new Intl.ListFormat('en-GB', { style: 'long', type: 'conjunction' });

// Three sentences built from the step and the graph alone, so a path reads the same with no
// LLM (docs/domain.md section 8). The LLM layer may write a better brief; this is what the
// user sees when it cannot.
export function writeBaselineBrief(step: GapStep, graph: SkillGraph): string {
  const { name } = graph.getSkill(step.skillId);
  const requirerNames = step.requiredBy.map((skillId) => graph.getSkill(skillId).name);
  return [
    describeLearning(step, name),
    describeReason(step.origin, requirerNames),
    `About ${String(step.hours)} hours.`,
  ].join(' ');
}

function describeLearning({ fromLevel, toLevel }: GapStep, name: string): string {
  const levelPhrase = `${LEVEL_NAMES[toLevel]}: ${LEVEL_DESCRIPTIONS[toLevel]}.`;
  return fromLevel === NO_LEVEL
    ? `Learn ${name} to ${levelPhrase}`
    : `Take ${name} from ${LEVEL_NAMES[fromLevel]} to ${levelPhrase}`;
}

function describeReason(origin: GapStep['origin'], requirerNames: readonly string[]): string {
  if (requirerNames.length === 0) return 'Your goal asks for it.';
  const verb = requirerNames.length === 1 ? 'builds' : 'build';
  const buildsOnIt = `${NAME_LIST.format(requirerNames)} ${verb} on it.`;
  return origin === 'goal' ? `Your goal asks for it, and ${buildsOnIt}` : buildsOnIt;
}
