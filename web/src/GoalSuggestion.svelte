<script lang="ts">
  import type { GoalMappingResult } from './lib/api.ts';
  import { SKILL_CATALOG } from './lib/bundled-skills.ts';
  import { describeGoalMapping } from './lib/describe-goal-mapping.ts';
  import { describeLevel } from './lib/describe-profile.ts';
  import type { TargetEntry } from './lib/gap-form.ts';
  import { toTargetEntries } from './lib/suggested-targets.ts';

  interface Props {
    answer: GoalMappingResult;
    onuse: (targets: readonly TargetEntry[]) => void;
  }

  const { answer, onuse }: Props = $props();

  const view = $derived(describeGoalMapping(answer));
</script>

<div class="suggestion">
  <!-- The word is the badge: the colour only backs it up. -->
  <p class="source">
    Answered by <span class="badge {view.badge}">{view.badge}</span>
    {#if answer.templateId !== null}
      <span class="hint">· template {answer.templateId}</span>
    {/if}
  </p>

  {#if view.reasonText !== null}
    <p class="reason">{view.reasonText}</p>
  {/if}
  {#if view.rationale !== null}
    <p class="reason">{view.rationale}</p>
  {/if}

  {#if view.hasTargets}
    <ul class="entry-list" aria-label="Suggested targets">
      {#each answer.targets as target (target.skillId)}
        <li>
          <span>
            <strong>{SKILL_CATALOG.nameOf(target.skillId)}</strong>
            · {describeLevel(target.level)}
          </span>
        </li>
      {/each}
    </ul>
    <button
      type="button"
      onclick={() => {
        onuse(toTargetEntries(answer.targets));
      }}
    >
      Use these targets
    </button>
    <p class="hint">This replaces the targets in section 2. You can still edit them there.</p>
  {:else}
    <p class="hint">No goal template matched. Add the targets by hand in section 2.</p>
  {/if}
</div>

<style>
  .suggestion {
    margin: var(--space-4) 0;
    padding: var(--space-4);
    border: 1px solid var(--color-rule);
    background: var(--color-surface);
  }

  .source {
    margin-bottom: var(--space-2);
  }

  .badge {
    display: inline-block;
    padding: 0.125rem 0.5rem;
    border: 1.5px solid var(--color-accent);
    border-radius: var(--radius-control);
    color: var(--color-accent);
    font-size: var(--text-small);
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .badge.fallback {
    border-color: var(--color-warning-ink);
    background: var(--color-warning-surface);
    color: var(--color-warning-ink);
  }

  .reason {
    margin-bottom: var(--space-2);
  }
</style>
