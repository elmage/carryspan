import { LEVEL_NAMES } from '../../../src/domain/levels.ts';
import type { PathDiff, StepTerms } from '../../../src/domain/path-diff.ts';
import { countOf } from './count-of.ts';

export interface DiffLine {
  readonly label: 'Added' | 'Removed' | 'Moved' | 'Completed' | 'Changed';
  readonly text: string;
}

export interface DiffView {
  readonly headline: string;
  // Only the kinds of change that happened, in the order added, removed, moved, completed, changed.
  readonly lines: readonly DiffLine[];
  readonly hoursText: string;
  // Set only when the next step is not the same one as before.
  readonly nextText: string | null;
  readonly unchangedText: string | null;
}

export interface VersionPair {
  readonly previousVersion: number;
  readonly version: number;
}

type NameOf = (skillId: number) => string;
type RemovalReason = PathDiff['removed'][number]['reason'];

const NO_NEXT_STEP = 'none';
const UNCHANGED_TEXT = 'The steps, their order and the hours are the same.';

// Typed by reason, so a reason the API adds fails typecheck here instead of showing a code.
const REMOVAL_TEXT = {
  excluded: 'you excluded it',
  'not-in-goal': 'no longer in the goal',
} as const satisfies Record<RemovalReason, string>;

function termsText({ fromLevel, toLevel, hours }: StepTerms): string {
  return `${LEVEL_NAMES[fromLevel]} to ${LEVEL_NAMES[toLevel]}, ${countOf(hours, 'hour')}`;
}

// A kind of change that did not happen has no line at all.
function lineOf(
  label: DiffLine['label'],
  entries: readonly string[],
  separator: string,
): readonly DiffLine[] {
  return entries.length === 0 ? [] : [{ label, text: entries.join(separator) }];
}

function describeLines(diff: PathDiff, nameOf: NameOf): readonly DiffLine[] {
  return [
    ...lineOf(
      'Added',
      diff.added.map(({ skillId }) => nameOf(skillId)),
      ', ',
    ),
    ...lineOf(
      'Removed',
      diff.removed.map(({ step, reason }) => `${nameOf(step.skillId)} (${REMOVAL_TEXT[reason]})`),
      '; ',
    ),
    ...lineOf(
      'Moved',
      diff.moved.map(
        ({ skillId, fromPosition, toPosition }) =>
          `${nameOf(skillId)}: step ${String(fromPosition)} → step ${String(toPosition)}`,
      ),
      '; ',
    ),
    ...lineOf(
      'Completed',
      diff.completed.map(({ skillId }) => nameOf(skillId)),
      ', ',
    ),
    ...lineOf(
      'Changed',
      diff.changed.map(
        ({ skillId, before, after }) =>
          `${nameOf(skillId)}: ${termsText(before)} → ${termsText(after)}`,
      ),
      '; ',
    ),
  ];
}

export function describeDiff(
  diff: PathDiff,
  { previousVersion, version }: VersionPair,
  nameOf: NameOf,
): DiffView {
  const lines = describeLines(diff, nameOf);
  const isNextStepSame = diff.nextStepBefore === diff.nextStepAfter;
  const isUnchanged =
    lines.length === 0 && diff.remainingHoursBefore === diff.remainingHoursAfter && isNextStepSame;
  const nameOfNext = (skillId: number | null): string =>
    skillId === null ? NO_NEXT_STEP : nameOf(skillId);
  return {
    headline:
      version === previousVersion
        ? `No new version: the plan reads the same as version ${String(version)}.`
        : `Replanned: version ${String(previousVersion)} → ${String(version)}.`,
    lines,
    hoursText: `Remaining hours: ${String(diff.remainingHoursBefore)} → ${String(diff.remainingHoursAfter)}`,
    nextText: isNextStepSame
      ? null
      : `Next step: ${nameOfNext(diff.nextStepBefore)} → ${nameOfNext(diff.nextStepAfter)}`,
    unchangedText: isUnchanged ? UNCHANGED_TEXT : null,
  };
}
