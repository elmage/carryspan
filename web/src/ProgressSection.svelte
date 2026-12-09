<script lang="ts">
  import type { PathProgress } from '../../src/domain/path-progress.ts';
  import type { StoredSkillProfile } from '../../src/domain/skill-profile.ts';
  import ErrorMessage from './ErrorMessage.svelte';
  import PathDiffBanner from './PathDiffBanner.svelte';
  import StepList from './StepList.svelte';
  import { type PlannedPath, markStepDone } from './lib/api.ts';
  import { SKILL_CATALOG } from './lib/bundled-skills.ts';
  import { describeDiff } from './lib/describe-diff.ts';
  import { describeProgress, toStepRows } from './lib/describe-path.ts';
  import { type ErrorView, toErrorView } from './lib/error-view.ts';
  import type { TargetEntry } from './lib/gap-form.ts';
  import { type ReplanSummary, requestPlan } from './lib/plan-request.ts';

  interface Props {
    profile: StoredSkillProfile | null;
    progress: PathProgress | null;
    // What the last replan changed; null when the last thing that happened was not a replan.
    lastReplan: ReplanSummary | null;
    targets: readonly TargetEntry[];
    excludedSkillIds: readonly number[];
    // The profile id comes with each result: a request may finish after a new profile is saved.
    onmarked: (profileId: number, progress: PathProgress) => void;
    onplanned: (profileId: number, result: PlannedPath) => void;
  }

  const { profile, progress, lastReplan, targets, excludedSkillIds, onmarked, onplanned }: Props =
    $props();

  let markingSkillId = $state<number | null>(null);
  let isReplanning = $state(false);
  let problems = $state.raw<readonly string[]>([]);
  let runError = $state.raw<ErrorView | null>(null);

  const isBusy = $derived(markingSkillId !== null || isReplanning);
  const rows = $derived(progress === null ? [] : toStepRows(progress, SKILL_CATALOG.nameOf));
  const diffView = $derived(
    lastReplan === null ? null : describeDiff(lastReplan.diff, lastReplan, SKILL_CATALOG.nameOf),
  );
  const statusText = $derived.by(() => {
    if (markingSkillId !== null) return `Marking ${SKILL_CATALOG.nameOf(markingSkillId)} done…`;
    if (isReplanning) return 'Replanning…';
    return progress === null ? '' : describeProgress(progress, SKILL_CATALOG.nameOf);
  });

  async function markDone(skillId: number): Promise<void> {
    if (profile === null) return;
    runError = null;
    problems = [];
    markingSkillId = skillId;
    try {
      onmarked(profile.id, await markStepDone(profile.id, skillId));
    } catch (error: unknown) {
      runError = toErrorView(error);
    } finally {
      markingSkillId = null;
    }
  }

  async function replan(): Promise<void> {
    if (profile === null) return;
    runError = null;
    problems = [];
    isReplanning = true;
    const outcome = await requestPlan(profile.id, targets, excludedSkillIds);
    isReplanning = false;
    if (outcome.kind === 'planned') onplanned(profile.id, outcome.result);
    else if (outcome.kind === 'invalid') problems = outcome.problems;
    else runError = outcome.error;
  }
</script>

{#if progress === null}
  <p class="hint">
    {profile === null
      ? 'Save a profile in section 1 first.'
      : 'Plan a path in section 3 first. Its steps appear here.'}
  </p>
{/if}

<!-- Always in the page: a live region that appears together with its text is often not read out. -->
<p class="status" role="status">{statusText}</p>

{#if progress !== null}
  {#if rows.length > 0}
    <StepList
      {rows}
      {markingSkillId}
      onmarkdone={(skillId: number) => {
        void markDone(skillId);
      }}
    />
  {/if}

  <button
    type="button"
    disabled={isBusy}
    onclick={() => {
      void replan();
    }}
  >
    {isReplanning ? 'Replanning…' : 'Replan'}
  </button>
  <p class="hint">
    Replan sends the targets and exclusions from section 2 again and shows what changed.
  </p>
{/if}

{#if problems.length > 0}
  <ErrorMessage view={{ message: 'Fix these before replanning:', issues: problems }} />
{/if}
{#if runError !== null}
  <ErrorMessage view={runError} />
{/if}

<div role="status">
  {#if diffView !== null}
    <PathDiffBanner view={diffView} />
  {/if}
</div>

<style>
  .status {
    margin: 0;
  }

  .status:not(:empty) {
    margin-top: var(--space-4);
    font-weight: 600;
  }
</style>
