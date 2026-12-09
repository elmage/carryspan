<script lang="ts">
  import {
    GOAL_TYPES,
    MAXIMUM_DAILY_MINUTES,
    MAXIMUM_GOAL_TEXT_LENGTH,
    MINIMUM_DAILY_MINUTES,
    type StoredSkillProfile,
  } from '../../src/domain/skill-profile.ts';
  import ErrorMessage from './ErrorMessage.svelte';
  import LevelSelect from './LevelSelect.svelte';
  import SkillSelect from './SkillSelect.svelte';
  import { createSkillProfile } from './lib/api.ts';
  import { SKILL_CATALOG } from './lib/bundled-skills.ts';
  import { describeLevel, describeYears } from './lib/describe-profile.ts';
  import { type ErrorView, toErrorView } from './lib/error-view.ts';
  import { type SkillEntry, buildProfile, parseSkillEntry } from './lib/profile-form.ts';
  import { NO_SKILL_CHOSEN, addSkill, removeSkill } from './lib/skill-list.ts';

  interface Props {
    onsaved: (profile: StoredSkillProfile) => void;
  }

  const { onsaved }: Props = $props();

  const profileFormId = $props.id();
  const DEFAULT_LEVEL = 2;
  const DEFAULT_DAILY_MINUTES = '60';

  // The form fields stay text until Save: a half-typed number is not an error yet.
  let goalType = $state('role');
  let goalText = $state('');
  let dailyMinutes = $state(DEFAULT_DAILY_MINUTES);

  let entries = $state.raw<readonly SkillEntry[]>([]);
  let pickedSkillId = $state(NO_SKILL_CHOSEN);
  let pickedLevel = $state(DEFAULT_LEVEL);
  let pickedYears = $state('');

  let entryProblems = $state.raw<readonly string[]>([]);
  let formProblems = $state.raw<readonly string[]>([]);
  let saveError = $state.raw<ErrorView | null>(null);
  let isSaving = $state(false);
  let savedProfile = $state.raw<StoredSkillProfile | null>(null);

  function addEntry(): void {
    const parsed = parseSkillEntry({
      skillId: pickedSkillId,
      level: pickedLevel,
      years: pickedYears,
    });
    const added = parsed.ok ? addSkill(entries, parsed.value) : parsed;
    if (!added.ok) {
      entryProblems = added.problems;
      return;
    }
    entries = added.value;
    entryProblems = [];
    pickedSkillId = NO_SKILL_CHOSEN;
    pickedYears = '';
  }

  async function save(): Promise<void> {
    saveError = null;
    const built = buildProfile({ goalType, goalText, dailyMinutes, skills: entries });
    if (!built.ok) {
      formProblems = built.problems;
      return;
    }
    formProblems = [];
    isSaving = true;
    try {
      const stored = await createSkillProfile(built.value);
      savedProfile = stored;
      onsaved(stored);
    } catch (error: unknown) {
      saveError = toErrorView(error);
    } finally {
      isSaving = false;
    }
  }
</script>

<form
  id={profileFormId}
  onsubmit={(event) => {
    event.preventDefault();
    void save();
  }}
>
  <fieldset>
    <legend>Your goal</legend>
    <div class="field-grid">
      <div>
        <label for="{profileFormId}-goal-type">Goal type</label>
        <select id="{profileFormId}-goal-type" bind:value={goalType}>
          {#each GOAL_TYPES as type (type)}
            <option value={type}>{type}</option>
          {/each}
        </select>
      </div>
      <div class="field-wide">
        <label for="{profileFormId}-goal-text">What do you want to be able to do?</label>
        <input
          id="{profileFormId}-goal-text"
          type="text"
          maxlength={MAXIMUM_GOAL_TEXT_LENGTH}
          autocomplete="off"
          bind:value={goalText}
        />
      </div>
    </div>
  </fieldset>

  <fieldset>
    <legend>Your time</legend>
    <label for="{profileFormId}-minutes">
      Daily minutes for learning ({MINIMUM_DAILY_MINUTES} to {MAXIMUM_DAILY_MINUTES})
    </label>
    <input
      id="{profileFormId}-minutes"
      class="narrow"
      type="text"
      inputmode="numeric"
      autocomplete="off"
      bind:value={dailyMinutes}
    />
  </fieldset>
</form>

<form
  onsubmit={(event) => {
    event.preventDefault();
    addEntry();
  }}
>
  <fieldset>
    <legend>Skills you already have</legend>
    <div class="field-grid">
      <SkillSelect label="Skill" bind:value={pickedSkillId} />
      <LevelSelect label="Level" bind:value={pickedLevel} />
      <div>
        <label for="{profileFormId}-years">Years of experience</label>
        <input
          id="{profileFormId}-years"
          type="text"
          inputmode="decimal"
          autocomplete="off"
          bind:value={pickedYears}
        />
      </div>
      <div>
        <button type="submit">Add skill</button>
      </div>
    </div>
    {#if entryProblems.length > 0}
      <ErrorMessage view={{ message: 'The skill was not added.', issues: entryProblems }} />
    {/if}
  </fieldset>
</form>

{#if entries.length === 0}
  <p class="hint">No skills added yet. A skill you leave out counts as level 0.</p>
{:else}
  <ul class="entry-list" aria-label="Skills added to the profile">
    {#each entries as entry (entry.skillId)}
      {@const name = SKILL_CATALOG.nameOf(entry.skillId)}
      <li>
        <span>
          <strong>{name}</strong> · {describeLevel(entry.level)} · {describeYears(
            entry.yearsOfExperience,
          )}
        </span>
        <button
          type="button"
          class="quiet"
          aria-label="Remove {name}"
          onclick={() => {
            entries = removeSkill(entries, entry.skillId);
          }}
        >
          Remove
        </button>
      </li>
    {/each}
  </ul>
{/if}

{#if formProblems.length > 0}
  <ErrorMessage view={{ message: 'Fix these before saving:', issues: formProblems }} />
{/if}
{#if saveError !== null}
  <ErrorMessage view={saveError} />
{/if}

<button type="submit" form={profileFormId} class="primary" disabled={isSaving}>
  {isSaving ? 'Saving…' : 'Save profile'}
</button>

<!-- Always in the page: a live region that appears together with its text is often not read out. -->
<p class="status" role="status">
  {savedProfile === null ? '' : `Profile ${String(savedProfile.id)} is saved.`}
</p>

{#if savedProfile !== null}
  <div class="saved">
    <h3>Saved profile</h3>
    <dl>
      <dt>Goal</dt>
      <dd>{savedProfile.goal.type}: {savedProfile.goal.text}</dd>
      <dt>Daily minutes</dt>
      <dd>{savedProfile.dailyMinutes}</dd>
      <dt>Skills</dt>
      <dd>
        {#if savedProfile.skills.length === 0}
          None
        {:else}
          <ul>
            {#each savedProfile.skills as skill (skill.skillId)}
              <li>
                {SKILL_CATALOG.nameOf(skill.skillId)} · {describeLevel(skill.level)} ·
                {describeYears(skill.yearsOfExperience)}
              </li>
            {/each}
          </ul>
        {/if}
      </dd>
    </dl>
  </div>
{/if}

<style>
  .narrow {
    max-width: 8rem;
  }

  .status {
    margin: 0;
  }

  .status:not(:empty) {
    margin-top: var(--space-3);
    font-weight: 600;
  }

  .saved {
    margin-top: var(--space-4);
    padding: var(--space-4) var(--space-6);
    border-left: 4px solid var(--color-accent);
    background: var(--color-note-surface);
  }

  dl {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: var(--space-2) var(--space-6);
    margin: 0;
  }

  dt {
    font-weight: 600;
  }

  dd {
    margin: 0;
  }

  dd ul {
    margin: 0;
    padding-left: var(--space-4);
  }
</style>
