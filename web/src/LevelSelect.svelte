<script lang="ts">
  import { LEVEL_NAMES } from '../../src/domain/levels.ts';

  interface Props {
    label: string;
    value: number;
  }

  let { label, value = $bindable() }: Props = $props();
  const selectId = $props.id();

  // 0 (none) is never a choice: a skill the user does not know has no entry at all.
  const LEVELS = [1, 2, 3, 4] as const;
</script>

<div>
  <label for={selectId}>{label}</label>
  <select id={selectId} bind:value>
    {#each LEVELS as level (level)}
      <option value={level}>{level} · {LEVEL_NAMES[level]}</option>
    {/each}
  </select>
</div>
