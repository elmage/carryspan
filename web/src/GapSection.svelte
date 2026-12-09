<script lang="ts">
  import type { GapAnalysis } from '../../src/domain/gap-analysis.ts';
  import type { StoredSkillProfile } from '../../src/domain/skill-profile.ts';
  import ErrorMessage from './ErrorMessage.svelte';
  import GapResult from './GapResult.svelte';
  import LevelSelect from './LevelSelect.svelte';
  import SkillSelect from './SkillSelect.svelte';
  import { analyzeGap } from './lib/api.ts';
  import { SKILL_CATALOG } from './lib/bundled-skills.ts';
  import { summarizeGap } from './lib/describe-gap.ts';
  import { describeLevel } from './lib/describe-profile.ts';
  import { type ErrorView, toErrorView } from './lib/error-view.ts';
  import { type TargetEntry, buildGoalSkills, parseTarget, withExclusion } from './lib/gap-form.ts';
  import { NO_SKILL_CHOSEN, addSkill, removeSkill } from './lib/skill-list.ts';

  interface Props {
    profile: StoredSkillProfile | null;
    // Owned by App, because section 3 fills the targets and plans from the same goal.
    targets: readonly TargetEntry[];
    excludedSkillIds: readonly number[];
  }

  let { profile, targets = $bindable(), excludedSkillIds = $bindable() }: Props = $props();

  const gapFormId = $props.id();
  const DEFAULT_TARGET_LEVEL = 3;

  let pickedSkillId = $state(NO_SKILL_CHOSEN);
  let pickedLevel = $state(DEFAULT_TARGET_LEVEL);

  let targetProblems = $state.raw<readonly string[]>([]);
  let runProblems = $state.raw<readonly string[]>([]);
  let runError = $state.raw<ErrorView | null>(null);
  let isRunning = $state(false);
  let analysis = $state.raw<GapAnalysis | null>(null);

  function addTarget(): void {
    const parsed = parseTarget({ skillId: pickedSkillId, level: pickedLevel });
    const added = parsed.ok ? addSkill(targets, parsed.value) : parsed;
    if (!added.ok) {
      targetProblems = added.problems;
      return;
    }
    targets = added.value;
    targetProblems = [];
    pickedSkillId = NO_SKILL_CHOSEN;
  }

  async function run(): Promise<void> {
    if (profile === null) return;
    runError = null;
    const built = buildGoalSkills(targets, excludedSkillIds);
    if (!built.ok) {
      runProblems = built.problems;
      return;
    }
    runProblems = [];
    isRunning = true;
    try {
      analysis = await analyzeGap(profile.id, built.value);
    } catch (error: unknown) {
      analysis = null;
      runError = toErrorView(error);
    } finally {
      isRunning = false;
    }
  }
</script>

{#if profile === null}
  <p class="hint">Save a profile in section 1 first. The analysis compares your targets with it.</p>
{:else}
  <p class="hint">Comparing with profile {profile.id}. Your goal: {profile.goal.text}</p>
{/if}

<fieldset class="inputs" disabled={profile === null}>
  <legend class="visually-hidden">Targets and exclusions for the gap analysis</legend>

  <form
    onsubmit={(event) => {
      event.preventDefault();
      addTarget();
    }}
  >
    <fieldset>
      <legend>Target skills</legend>
      <div class="field-grid">
        <SkillSelect label="Skill" bind:value={pickedSkillId} />
        <LevelSelect label="Level to reach" bind:value={pickedLevel} />
        <div>
          <button type="submit">Add target</button>
        </div>
      </div>
      {#if targetProblems.length > 0}
        <ErrorMessage view={{ message: 'The target was not added.', issues: targetProblems }} />
      {/if}
    </fieldset>
  </form>

  {#if targets.length === 0}
    <p class="hint">No targets yet.</p>
  {:else}
    <ul class="entry-list" aria-label="Target skills">
      {#each targets as target (target.skillId)}
        {@const name = SKILL_CATALOG.nameOf(target.skillId)}
        <li>
          <span><strong>{name}</strong> · {describeLevel(target.level)}</span>
          <button
            type="button"
            class="quiet"
            aria-label="Remove {name}"
            onclick={() => {
              targets = removeSkill(targets, target.skillId);
            }}
          >
            Remove
          </button>
        </li>
      {/each}
    </ul>
  {/if}

  <form
    onsubmit={(event) => {
      event.preventDefault();
      void run();
    }}
  >
    <fieldset>
      <legend>Exclude skills</legend>
      <p class="hint">A ticked skill stays out of the plan, even as a prerequisite.</p>
      <ul class="exclusions">
        {#each SKILL_CATALOG.skills as skill (skill.id)}
          <li>
            <input
              id="{gapFormId}-exclude-{skill.id}"
              type="checkbox"
              checked={excludedSkillIds.includes(skill.id)}
              onchange={(event) => {
                excludedSkillIds = withExclusion(
                  excludedSkillIds,
                  skill.id,
                  event.currentTarget.checked,
                );
              }}
            />
            <label for="{gapFormId}-exclude-{skill.id}">{skill.name}</label>
          </li>
        {/each}
      </ul>
    </fieldset>

    {#if runProblems.length > 0}
      <ErrorMessage view={{ message: 'Fix these before running:', issues: runProblems }} />
    {/if}
    {#if runError !== null}
      <ErrorMessage view={runError} />
    {/if}

    <button type="submit" class="primary" disabled={isRunning}>
      {isRunning ? 'Running…' : 'Run gap analysis'}
    </button>
  </form>
</fieldset>

<!-- Always in the page: a live region that appears together with its text is often not read out. -->
<p class="status" role="status">{analysis === null ? '' : summarizeGap(analysis)}</p>

{#if analysis !== null}
  <GapResult {analysis} />
{/if}

<style>
  .inputs {
    margin: 0;
  }

  .status {
    margin: 0;
  }

  .status:not(:empty) {
    margin-top: var(--space-4);
    font-weight: 600;
  }

  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .exclusions {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr));
    gap: var(--space-1) var(--space-4);
    max-height: 14rem;
    margin: 0;
    padding: var(--space-2) var(--space-3);
    overflow-y: auto;
    border: 1px solid var(--color-rule);
    background: var(--color-surface);
    list-style: none;
  }

  .exclusions li {
    display: flex;
    gap: var(--space-2);
    align-items: center;
  }

  .exclusions label {
    margin: 0;
    font-size: inherit;
    font-weight: 400;
  }
</style>
