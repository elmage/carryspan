<script lang="ts">
  import type { PlanWarning } from '../../src/domain/plan-warning.ts';
  import { SKILL_CATALOG } from './lib/bundled-skills.ts';
  import { describeWarning } from './lib/describe-warning.ts';

  interface Props {
    warnings: readonly PlanWarning[];
  }

  const { warnings }: Props = $props();

  const views = $derived(warnings.map((warning) => describeWarning(warning, SKILL_CATALOG.nameOf)));
</script>

{#if views.length > 0}
  <h4>Warnings and notes</h4>
  <ul class="warnings">
    {#each views as view, index (index)}
      <li class={view.severity}>
        <span class="label">{view.label}</span>
        {view.text}
      </li>
    {/each}
  </ul>
{/if}

<style>
  .warnings {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .warnings li {
    margin-bottom: var(--space-2);
    padding: var(--space-2) var(--space-4);
    border-left: 4px solid var(--color-accent);
    background: var(--color-note-surface);
  }

  .warnings li.warning {
    border-left-color: var(--color-warning-ink);
    background: var(--color-warning-surface);
    color: var(--color-warning-ink);
  }

  .label {
    margin-right: var(--space-2);
    font-size: var(--text-small);
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
</style>
