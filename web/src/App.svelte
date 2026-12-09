<script lang="ts">
  import type { PathProgress } from '../../src/domain/path-progress.ts';
  import type { StoredSkillProfile } from '../../src/domain/skill-profile.ts';
  import Chapter from './Chapter.svelte';
  import GapSection from './GapSection.svelte';
  import PathSection from './PathSection.svelte';
  import ProfileSection from './ProfileSection.svelte';
  import ProgressSection from './ProgressSection.svelte';
  import { type AgentStatusState, loadAgentStatus } from './lib/agent-controls.ts';
  import type { PlannedPath } from './lib/api.ts';
  import { describeFailure } from './lib/describe-failure.ts';
  import type { TargetEntry } from './lib/gap-form.ts';
  import { fetchHealth } from './lib/health.ts';
  import { type ReplanSummary, summarizeReplan } from './lib/plan-request.ts';

  const healthCheck = fetchHealth();

  // Sections 1 to 4 meet here: the profile the first one saves is the one the others read, and
  // the targets that section 2 edits are the goal that sections 3 and 4 plan.
  let savedProfile = $state.raw<StoredSkillProfile | null>(null);
  let targets = $state.raw<readonly TargetEntry[]>([]);
  let excludedSkillIds = $state.raw<readonly number[]>([]);
  let progress = $state.raw<PathProgress | null>(null);
  let lastReplan = $state.raw<ReplanSummary | null>(null);

  // Read once on load: whether the agent has a key and whether faults may be simulated.
  let agentStatus = $state.raw<AgentStatusState>({ kind: 'loading' });
  void loadAgentStatus().then((state) => {
    agentStatus = state;
  });

  function startOver(profile: StoredSkillProfile): void {
    savedProfile = profile;
    targets = [];
    excludedSkillIds = [];
    progress = null;
    lastReplan = null;
  }

  // A request can finish after the user saved another profile. Its section is gone by then, but
  // the callback still runs, so a result for a profile that is no longer shown is dropped.
  const isCurrentProfile = (profileId: number): boolean => savedProfile?.id === profileId;

  function acceptPlan(profileId: number, result: PlannedPath): void {
    if (!isCurrentProfile(profileId)) return;
    lastReplan = summarizeReplan(progress, result);
    progress = result.path;
  }

  function acceptProgress(profileId: number, updated: PathProgress): void {
    if (!isCurrentProfile(profileId)) return;
    progress = updated;
    lastReplan = null;
  }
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
    <ProfileSection onsaved={startOver} />
  </Chapter>

  <Chapter chapterNumber={2} title="Gap analysis">
    <!-- A new profile starts a new analysis: the key remounts the section and clears the result. -->
    {#key savedProfile?.id}
      <GapSection profile={savedProfile} bind:targets bind:excludedSkillIds />
    {/key}
  </Chapter>

  <Chapter chapterNumber={3} title="Learning path">
    {#key savedProfile?.id}
      <PathSection
        profile={savedProfile}
        {agentStatus}
        {targets}
        {excludedSkillIds}
        {progress}
        onusetargets={(chosen: readonly TargetEntry[]) => {
          targets = chosen;
        }}
        onplanned={acceptPlan}
      />
    {/key}
  </Chapter>

  <Chapter chapterNumber={4} title="Progress">
    {#key savedProfile?.id}
      <ProgressSection
        profile={savedProfile}
        {progress}
        {lastReplan}
        {targets}
        {excludedSkillIds}
        onmarked={acceptProgress}
        onplanned={acceptPlan}
      />
    {/key}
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
