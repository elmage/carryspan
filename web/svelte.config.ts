import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

// Forced runes mode: Svelte 4 syntax (export let, $:, on:click) fails pnpm typecheck (AGENTS.md).
export default {
  preprocess: vitePreprocess(),
  compilerOptions: { runes: true },
};
