<script lang="ts">
  import type { PathProgress } from '../../src/domain/path-progress.ts';
  import type { StoredSkillProfile } from '../../src/domain/skill-profile.ts';
  import ErrorMessage from './ErrorMessage.svelte';
  import GoalSuggestion from './GoalSuggestion.svelte';
  import StepList from './StepList.svelte';
  import WarningList from './WarningList.svelte';
  import {
    type AgentStatusState,
    FAULT_CHOICES,
    describeAgentControls,
    toSuggestOptions,
  } from './lib/agent-controls.ts';
  import { type GoalMappingResult, type PlannedPath, suggestTargets } from './lib/api.ts';
  import { SKILL_CATALOG } from './lib/bundled-skills.ts';
  import { NOTHING_TO_LEARN } from './lib/describe-gap.ts';
  import { describePathTotal, toStepRows } from './lib/describe-path.ts';
  import { type ErrorView, toErrorView } from './lib/error-view.ts';
  import type { TargetEntry } from './lib/gap-form.ts';
  import { requestPlan } from './lib/plan-request.ts';

  interface Props {
    profile: StoredSkillProfile | null;
    agentStatus: AgentStatusState;
    targets: readonly TargetEntry[];
    excludedSkillIds: readonly number[];
    // The path on screen, owned by App because section 4 works on the same one.
    progress: PathProgress | null;
    onusetargets: (targets: readonly TargetEntry[]) => void;
    // The profile id comes with the result: the request may finish after a new profile is saved.
    onplanned: (profileId: number, result: PlannedPath) => void;
  }

  const {
    profile,
    agentStatus,
    targets,
    excludedSkillIds,
    progress,
    onusetargets,
    onplanned,
  }: Props = $props();

  const formId = $props.id();
  const NO_FAULT = '';

  let isToggleOn = $state(true);
  let faultValue = $state(NO_FAULT);
  let suggestion = $state.raw<GoalMappingResult | null>(null);
  let isSuggesting = $state(false);
  let isPlanning = $state(false);
  let problems = $state.raw<readonly string[]>([]);
  let runError = $state.raw<ErrorView | null>(null);

  const controls = $derived(describeAgentControls(agentStatus, isToggleOn));
  const isBusy = $derived(isSuggesting || isPlanning);
  const rows = $derived(progress === null ? [] : toStepRows(progress, SKILL_CATALOG.nameOf));
  // What a suggestion will send, so the waiting text names what is really asked.
  const suggestOptions = $derived(toSuggestOptions(agentStatus, isToggleOn, faultValue));
  const statusText = $derived.by(() => {
    if (isSuggesting) {
      return suggestOptions.isAgentRequested ? 'Asking the agent…' : 'Matching keywords…';
    }
    if (isPlanning) return 'Planning the path…';
    return progress === null ? '' : describePathTotal(progress);
  });

  async function suggest(): Promise<void> {
    if (profile === null) return;
    runError = null;
    problems = [];
    isSuggesting = true;
    try {
      suggestion = await suggestTargets(profile.id, suggestOptions);
    } catch (error: unknown) {
      suggestion = null;
      runError = toErrorView(error);
    } finally {
      isSuggesting = false;
    }
  }

  async function plan(): Promise<void> {
    if (profile === null) return;
    runError = null;
    problems = [];
    isPlanning = true;
    const outcome = await requestPlan(profile.id, targets, excludedSkillIds);
    isPlanning = false;
    if (outcome.kind === 'planned') onplanned(profile.id, outcome.result);
    else if (outcome.kind === 'invalid') problems = outcome.problems;
    else runError = outcome.error;
  }
</script>

{#if profile === null}
  <p class="hint">Save a profile in section 1 first. The path is planned for that profile.</p>
{/if}

<fieldset class="inputs" disabled={profile === null}>
  <legend class="visually-hidden">Goal, agent options and path</legend>

  <label for="{formId}-goal">Your goal, saved in section 1</label>
  <input id="{formId}-goal" type="text" readonly value={profile?.goal.text ?? ''} />
  <p class="hint">To try another goal, save a new profile in section 1.</p>

  <div class="agent-controls">
    <div class="toggle">
      <input
        id="{formId}-use-agent"
        type="checkbox"
        checked={controls.isToggleChecked}
        disabled={controls.isToggleDisabled || isBusy}
        onchange={(event) => {
          isToggleOn = event.currentTarget.checked;
        }}
      />
      <label for="{formId}-use-agent">Use agent</label>
    </div>
    {#if controls.note !== null}
      <p class="hint">{controls.note}</p>
    {/if}

    {#if controls.showFaultSelect}
      <label for="{formId}-fault">Simulate failure</label>
      <select
        id="{formId}-fault"
        bind:value={faultValue}
        disabled={controls.isFaultSelectDisabled || isBusy}
      >
        <option value={NO_FAULT}>None</option>
        {#each FAULT_CHOICES as choice (choice)}
          <option value={choice}>{choice}</option>
        {/each}
      </select>
      <p class="hint">For a demo: the next suggestion fails this way and falls back to keywords.</p>
    {/if}
  </div>

  <div class="actions">
    <button
      type="button"
      disabled={isBusy}
      onclick={() => {
        void suggest();
      }}
    >
      {isSuggesting ? 'Suggesting…' : 'Suggest targets'}
    </button>
    <button
      type="button"
      class="primary"
      disabled={isBusy}
      onclick={() => {
        void plan();
      }}
    >
      {isPlanning ? 'Planning…' : 'Plan path'}
    </button>
  </div>
  <p class="hint">Plan path uses the targets and exclusions in section 2.</p>
</fieldset>

{#if problems.length > 0}
  <ErrorMessage view={{ message: 'Fix these before planning:', issues: problems }} />
{/if}
{#if runError !== null}
  <ErrorMessage view={runError} />
{/if}

<!-- Always in the page: a live region that appears together with its text is often not read out. -->
<p class="status" role="status">{statusText}</p>

{#if suggestion !== null}
  <GoalSuggestion answer={suggestion} onuse={onusetargets} />
{/if}

{#if progress !== null}
  {#if rows.length === 0}
    <p class="hint">{NOTHING_TO_LEARN}</p>
  {:else}
    <StepList {rows} />
  {/if}
  <WarningList warnings={progress.warnings} />
{:else if profile !== null && !isPlanning}
  <p class="hint">No path yet. Add targets in section 2, then press Plan path.</p>
{/if}

<style>
  .inputs {
    margin: 0;
  }

  .agent-controls {
    margin: var(--space-4) 0;
  }

  .toggle {
    display: flex;
    gap: var(--space-2);
    align-items: center;
  }

  .toggle label {
    margin: 0;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
    margin-top: var(--space-4);
  }

  .status {
    margin: 0;
  }

  .status:not(:empty) {
    margin-top: var(--space-4);
    font-weight: 600;
  }

  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
</style>
