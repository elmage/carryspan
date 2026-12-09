<script lang="ts">
  import type { GapAnalysis } from '../../src/domain/gap-analysis.ts';
  import { LEVEL_NAMES } from '../../src/domain/levels.ts';
  import { SKILL_CATALOG } from './lib/bundled-skills.ts';
  import { describeWarning } from './lib/describe-warning.ts';

  interface Props {
    analysis: GapAnalysis;
  }

  const { analysis }: Props = $props();

  const warnings = $derived(
    analysis.warnings.map((warning) => describeWarning(warning, SKILL_CATALOG.nameOf)),
  );
  const namesOf = (skillIds: readonly number[]): string =>
    skillIds.map((skillId) => SKILL_CATALOG.nameOf(skillId)).join(', ');
</script>

<div class="result">
  <h3>Result</h3>

  {#if warnings.length > 0}
    <h4>Warnings and notes</h4>
    <ul class="warnings">
      {#each warnings as warning, index (index)}
        <li class={warning.severity}>
          <span class="label">{warning.label}</span>
          {warning.text}
        </li>
      {/each}
    </ul>
  {/if}

  <h4>Skills to learn</h4>
  {#if analysis.steps.length === 0}
    <p class="hint">Nothing to learn for these targets.</p>
  {:else}
    <!-- Ascending by skill id, not the order to learn them in: that is section 3. -->
    <ul class="entry-list">
      {#each analysis.steps as step (step.skillId)}
        <li>
          <span>
            <strong>{SKILL_CATALOG.nameOf(step.skillId)}</strong>
            · {LEVEL_NAMES[step.fromLevel]} → {LEVEL_NAMES[step.toLevel]}
            {#if step.requiredBy.length > 0}
              <span class="hint">· needed by {namesOf(step.requiredBy)}</span>
            {/if}
          </span>
          <span class="meta">
            {step.hours} h · {step.origin === 'goal' ? 'goal' : 'prerequisite'}
          </span>
        </li>
      {/each}
    </ul>
  {/if}

  {#if analysis.alreadyMet.length > 0}
    <h4>Already met</h4>
    <p>{namesOf(analysis.alreadyMet)}</p>
  {/if}
</div>

<style>
  .result {
    margin-top: var(--space-8);
  }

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

  .meta {
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
</style>
