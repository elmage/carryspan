<script lang="ts">
  import type { GapAnalysis } from '../../src/domain/gap-analysis.ts';
  import { LEVEL_NAMES } from '../../src/domain/levels.ts';
  import WarningList from './WarningList.svelte';
  import { SKILL_CATALOG } from './lib/bundled-skills.ts';
  import { describeStepOrigin, joinSkillNames } from './lib/describe-gap.ts';

  interface Props {
    analysis: GapAnalysis;
  }

  const { analysis }: Props = $props();

  const namesOf = (skillIds: readonly number[]): string =>
    joinSkillNames(skillIds, SKILL_CATALOG.nameOf);
</script>

<div class="result">
  <h3>Result</h3>

  <WarningList warnings={analysis.warnings} />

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
            {step.hours} h · {describeStepOrigin(step.origin)}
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

  .meta {
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
</style>
