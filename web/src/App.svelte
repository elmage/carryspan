<script lang="ts">
  import { describeFailure } from './lib/describe-failure.ts';
  import { fetchHealth } from './lib/health.ts';

  const healthCheck = fetchHealth();
</script>

<main>
  <h1>Carryspan</h1>
  {#await healthCheck}
    <p>Checking the API…</p>
  {:then health}
    <p>API status: {health.status}</p>
  {:catch error}
    <p role="alert">API unavailable: {describeFailure(error)}</p>
  {/await}
</main>

<style>
  main {
    max-width: 40rem;
    margin: 4rem auto;
    padding: 0 1rem;
    font-family: system-ui, sans-serif;
  }
</style>
