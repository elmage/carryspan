<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    chapterNumber: number;
    title: string;
    children: Snippet;
  }

  const { chapterNumber, title, children }: Props = $props();
  const headingId = $props.id();
</script>

<!-- The number and the name are one heading, so a screen reader reads "1 Skill profile". -->
<section class="chapter" aria-labelledby={headingId}>
  <h2 id={headingId}>
    <span class="numeral">{chapterNumber}</span>
    <span>{title}</span>
  </h2>
  {@render children()}
</section>

<style>
  .chapter {
    padding-block: var(--space-chapter);
    border-top: 2px solid var(--color-ink);
  }

  h2 {
    display: flex;
    align-items: baseline;
    gap: var(--space-4);
    margin-bottom: var(--space-6);
    font-size: var(--text-chapter);
  }

  .numeral {
    min-width: 1ch;
    color: var(--color-accent);
    font-size: var(--text-numeral);
    line-height: 0.9;
  }
</style>
