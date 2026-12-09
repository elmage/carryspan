<script lang="ts">
  import type { ErrorView } from './lib/error-view.ts';

  interface Props {
    view: ErrorView;
  }

  const { view }: Props = $props();
</script>

<div class="error" role="alert">
  <p>{view.message}</p>
  {#if view.issues.length > 0}
    <ul>
      {#each view.issues as issue, index (index)}
        <li>{issue}</li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .error {
    margin: var(--space-4) 0;
    padding: var(--space-3) var(--space-4);
    border-left: 4px solid var(--color-error-ink);
    background: var(--color-error-surface);
    color: var(--color-error-ink);
  }

  p {
    margin: 0;
    font-weight: 600;
  }

  ul {
    margin: var(--space-2) 0 0;
    padding-left: var(--space-6);
  }
</style>
