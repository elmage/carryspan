<script lang="ts">
  import type { DiffView } from './lib/describe-diff.ts';

  interface Props {
    view: DiffView;
  }

  const { view }: Props = $props();
</script>

<div class="banner">
  <p class="headline">{view.headline}</p>

  {#if view.lines.length > 0}
    <dl>
      {#each view.lines as line (line.label)}
        <dt>{line.label}</dt>
        <dd>{line.text}</dd>
      {/each}
    </dl>
  {/if}

  {#if view.unchangedText !== null}
    <p>{view.unchangedText}</p>
  {/if}

  <p class="hours">{view.hoursText}</p>
  {#if view.nextText !== null}
    <p>{view.nextText}</p>
  {/if}
</div>

<style>
  .banner {
    margin: var(--space-4) 0;
    padding: var(--space-3) var(--space-4);
    border-left: 4px solid var(--color-accent);
    background: var(--color-note-surface);
  }

  p {
    margin: 0 0 var(--space-1);
  }

  .headline {
    font-weight: 700;
  }

  dl {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: var(--space-1) var(--space-4);
    margin: var(--space-2) 0;
  }

  dt {
    font-size: var(--text-small);
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  dd {
    margin: 0;
  }

  .hours {
    font-variant-numeric: tabular-nums;
  }

  @media (max-width: 30rem) {
    dl {
      grid-template-columns: 1fr;
    }
  }
</style>
