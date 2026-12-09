<script lang="ts">
  import type { StoredSkillProfile } from '../../src/domain/skill-profile.ts';
  import Chapter from './Chapter.svelte';
  import GapSection from './GapSection.svelte';
  import ProfileSection from './ProfileSection.svelte';
  import { describeFailure } from './lib/describe-failure.ts';
  import { fetchHealth } from './lib/health.ts';

  const healthCheck = fetchHealth();

  // Sections 1 and 2 meet here: the profile the first one saves is the one the second one reads.
  let savedProfile = $state.raw<StoredSkillProfile | null>(null);
</script>

<header class="masthead">
  <h1>Carryspan</h1>
  <p class="tagline">Personal learning paths from a skill graph</p>
  {#await healthCheck}
    <p class="api-status">Checking the API…</p>
  {:then health}
    <p class="api-status">API status: {health.status}</p>
  {:catch error}
    <p class="api-status" role="alert">API unavailable: {describeFailure(error)}</p>
  {/await}
</header>

<main>
  <Chapter chapterNumber={1} title="Skill profile">
    <ProfileSection
      onsaved={(profile: StoredSkillProfile) => {
        savedProfile = profile;
      }}
    />
  </Chapter>

  <Chapter chapterNumber={2} title="Gap analysis">
    <!-- A new profile starts a new analysis: the key remounts the section and clears the result. -->
    {#key savedProfile?.id}
      <GapSection profile={savedProfile} />
    {/key}
  </Chapter>

  <Chapter chapterNumber={3} title="Learning path">
    <p class="hint">Added in the next step.</p>
  </Chapter>

  <Chapter chapterNumber={4} title="Progress">
    <p class="hint">Added in the next step.</p>
  </Chapter>
</main>

<style>
  .masthead,
  main {
    max-width: var(--column-width);
    margin-inline: auto;
    padding-inline: var(--space-4);
  }

  .masthead {
    padding-top: var(--space-8);
    padding-bottom: var(--space-6);
  }

  h1 {
    font-size: var(--text-title);
    letter-spacing: -0.02em;
  }

  .tagline {
    margin: var(--space-2) 0 var(--space-3);
    color: var(--color-muted);
  }

  .api-status {
    margin: 0;
    color: var(--color-muted);
    font-size: var(--text-small);
  }
</style>
