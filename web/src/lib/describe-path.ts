import { LEVEL_NAMES } from '../../../src/domain/levels.ts';
import type { PathProgress, TrackedStep } from '../../../src/domain/path-progress.ts';
import { countOf } from './count-of.ts';
import { NOTHING_TO_LEARN } from './describe-gap.ts';

export interface StepRow {
  readonly skillId: number;
  readonly position: number;
  readonly name: string;
  readonly levelText: string;
  readonly hoursText: string;
  // The skills this step is a prerequisite of; null for a step the goal asked for.
  readonly neededBy: string | null;
  readonly state: TrackedStep['state'];
  // The state in words, so it never depends on colour or a strike-through alone.
  readonly stateText: 'Next' | 'Open' | 'Done';
  readonly isNext: boolean;
}

type NameOf = (skillId: number) => string;

function stateTextOf(state: TrackedStep['state'], isNext: boolean): StepRow['stateText'] {
  if (state === 'done') return 'Done';
  return isNext ? 'Next' : 'Open';
}

// The next step is the first open one, which trackProgress names as nextStep.
export function toStepRows(progress: PathProgress, nameOf: NameOf): readonly StepRow[] {
  return progress.steps.map((step) => {
    const isNext = step.skillId === progress.nextStep;
    return {
      skillId: step.skillId,
      position: step.position,
      name: nameOf(step.skillId),
      levelText: `${LEVEL_NAMES[step.fromLevel]} → ${LEVEL_NAMES[step.toLevel]}`,
      hoursText: countOf(step.hours, 'hour'),
      neededBy: step.requiredBy.length === 0 ? null : step.requiredBy.map(nameOf).join(', '),
      state: step.state,
      stateText: stateTextOf(step.state, isNext),
      isNext,
    };
  });
}

// What was planned, whatever is done since: the hours are those the version was stored with.
export function describePathTotal({ version, steps, totalHours }: PathProgress): string {
  return `Version ${String(version)}: ${countOf(steps.length, 'step')}, ${countOf(totalHours, 'hour')}.`;
}

export function describeProgress(progress: PathProgress, nameOf: NameOf): string {
  const { steps, nextStep, remainingHours } = progress;
  if (steps.length === 0) return NOTHING_TO_LEARN;
  if (nextStep === null) return 'All steps are done.';
  const doneCount = steps.filter(({ state }) => state === 'done').length;
  return `${String(doneCount)} of ${countOf(steps.length, 'step')} done · ${countOf(remainingHours, 'hour')} left · next: ${nameOf(nextStep)}`;
}
