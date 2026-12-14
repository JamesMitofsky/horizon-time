<script lang="ts">
  import {
    ApiError,
    createRoom,
    devSignIn,
    fetchMe,
    refusalText,
    type Me,
  } from "../api.ts";
  import PageColumn from "./PageColumn.svelte";

  const PROVIDER_NAMES = { github: "GitHub", google: "Google" } as const;

  let me = $state<Me | null>(null);
  let error = $state<string | null>(null);
  let devName = $state("");

  const load = () =>
    fetchMe().then(
      (m) => (me = m),
      (e: Error) => (error = e.message),
    );
  void load();

  async function newCall() {
    error = null;
    try {
      const { slug } = await createRoom();
      location.assign(`/r/${slug}`);
    } catch (e) {
      error =
        e instanceof ApiError
          ? (refusalText[e.message] ?? e.message)
          : String(e);
    }
  }

  function signInLocally(e: SubmitEvent) {
    e.preventDefault();
    void devSignIn(devName).then(load, (err: Error) => (error = err.message));
  }
</script>

<PageColumn>
  <!-- With no heading, the page is its button: in the middle of the page,
       anything under it (sign-in, an error) centred beneath it. -->
  <div class="flex flex-1 flex-col items-center justify-center text-center">
    {#if !me}
      <p class="text-muted">{error ?? "Loading…"}</p>
    {:else}
      <div class="flex flex-wrap items-center justify-center gap-2">
        <button class="button-glass" onclick={newCall}
          >Open a Portal To Distant Horizons</button
        >
      </div>
      {#if !me.user && (me.providers.length || me.devLogin)}
        <p class="mt-10 text-sm text-muted">
          Signing in is optional. Without it, you're the host only in this
          browser.
        </p>
        {#if me.providers.length}
          <div class="mt-3 flex flex-wrap items-center justify-center gap-2">
            {#each me.providers as p (p)}
              <a class="button-secondary" href={`/api/auth/${p}/start?next=/`}>
                Sign in with {PROVIDER_NAMES[p]}
              </a>
            {/each}
          </div>
        {/if}
        {#if me.devLogin}
          <form
            class="mt-3 flex flex-wrap items-center justify-center gap-2"
            onsubmit={signInLocally}
          >
            <input
              class="field max-w-xs"
              placeholder="Local sign-in name"
              bind:value={devName}
            />
            <button type="submit" class="button-secondary">
              Sign in locally
            </button>
          </form>
        {/if}
      {/if}
    {/if}
    {#if me && error}
      <p class="mt-3 text-sm text-red-700 dark:text-red-400" role="status">
        {error}
      </p>
    {/if}
  </div>
</PageColumn>
