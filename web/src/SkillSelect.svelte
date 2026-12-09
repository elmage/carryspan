<script lang="ts">
  import { SKILL_CATALOG } from './lib/bundled-skills.ts';
  import { NO_SKILL_CHOSEN } from './lib/skill-list.ts';

  interface Props {
    label: string;
    // NO_SKILL_CHOSEN while nothing is picked: the placeholder option has that value.
    value: number;
  }

  let { label, value = $bindable() }: Props = $props();
  const selectId = $props.id();
</script>

<div>
  <label for={selectId}>{label}</label>
  <select id={selectId} bind:value>
    <option value={NO_SKILL_CHOSEN} disabled>Choose a skill</option>
    {#each SKILL_CATALOG.skills as skill (skill.id)}
      <option value={skill.id}>{skill.name}</option>
    {/each}
  </select>
</div>
