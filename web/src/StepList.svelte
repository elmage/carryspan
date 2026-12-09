<script lang="ts">
  import type { StepRow } from './lib/describe-path.ts';

  interface Props {
    rows: readonly StepRow[];
    // Left out in section 3, which only shows the path. Given in section 4, which marks steps done.
    onmarkdone?: (skillId: number) => void;
    // The step a request is marking now: every button waits for it, so two requests never overlap.
    markingSkillId?: number | null;
  }

  const { rows, onmarkdone, markingSkillId = null }: Props = $props();
</script>

<!-- The <ol> says "ordered" to a screen reader; the number is for the eye. -->
<ol class="steps">
  {#each rows as row (row.skillId)}
    <li class:done={row.state === 'done'} class:next={row.isNext}>
      <span class="position" aria-hidden="true">{row.position}</span>
      <div class="body">
        <p class="headline">
          <strong>{row.name}</strong>
          <span class="state">{row.stateText}</span>
        </p>
        <p class="detail">
          <span class="meta">{row.levelText} · {row.hoursText}</span>
          {#if row.neededBy !== null}
            <span class="hint">· needed by {row.neededBy}</span>
          {/if}
        </p>
      </div>
      {#if onmarkdone !== undefined}
        <button
          type="button"
          aria-label="Mark {row.name} done"
          disabled={row.state === 'done' || markingSkillId !== null}
          onclick={() => {
            onmarkdone(row.skillId);
          }}
        >
          {markingSkillId === row.skillId ? 'Marking…' : 'Mark done'}
        </button>
      {/if}
    </li>
  {/each}
</ol>

<style>
  .steps {
    margin: var(--space-4) 0;
    padding: 0;
    border-top: 1px solid var(--color-rule);
    list-style: none;
  }

  li {
    display: grid;
    grid-template-columns: 2.5rem 1fr auto;
    gap: var(--space-2) var(--space-4);
    align-items: center;
    padding: var(--space-3) 0;
    border-bottom: 1px solid var(--color-rule);
  }

  /* The next step is marked by a rule and by the word Next, never by colour alone. */
  li.next {
    padding-left: var(--space-3);
    border-left: 4px solid var(--color-accent);
  }

  .position {
    color: var(--color-muted);
    font-family: var(--font-display);
    font-size: 1.5rem;
    font-variant-numeric: tabular-nums;
    line-height: 1;
  }

  .body p {
    margin: 0;
  }

  .state {
    margin-left: var(--space-2);
    font-size: var(--text-small);
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  li.done .headline strong {
    color: var(--color-muted);
  }

  li.next .state {
    color: var(--color-accent);
  }

  .meta {
    font-variant-numeric: tabular-nums;
  }

  @media (max-width: 30rem) {
    li {
      grid-template-columns: 2rem 1fr;
    }

    li button {
      grid-column: 2;
      justify-self: start;
    }
  }
</style>
