<script lang="ts">
  import {
    ApiError,
    createRoom,
    devSignIn,
    fetchMe,
    refusalText,
    signOut,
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

<PageColumn heading="Video calls">
  {#if !me}
    <p class="text-muted">{error ?? "Loading…"}</p>
  {:else if me.user}
    <p>Signed in as {me.user.name}.</p>
    <div class="mt-6 flex flex-wrap items-center gap-2">
      <button class="button-primary" onclick={newCall}>New call</button>
      <button
        class="button-secondary"
        onclick={() => void signOut().then(load)}
      >
        Sign out
      </button>
    </div>
  {:else}
    <p>
      Sign in to start a call. Anyone with the link can join it, no account
      needed.
    </p>
    <div class="mt-6 flex flex-wrap items-center gap-2">
      {#each me.providers as p (p)}
        <a class="button-primary" href={`/api/auth/${p}/start?next=/`}>
          Sign in with {PROVIDER_NAMES[p]}
        </a>
      {/each}
    </div>
    {#if me.devLogin}
      <form
        class="mt-4 flex flex-wrap items-center gap-2"
        onsubmit={signInLocally}
      >
        <input
          class="field max-w-xs"
          placeholder="Local sign-in name"
          bind:value={devName}
        />
        <button type="submit" class="button-secondary">Sign in locally</button>
      </form>
    {/if}
    {#if !me.providers.length && !me.devLogin}
      <p class="mt-4 text-sm text-muted">No sign-in provider is configured.</p>
    {/if}
  {/if}
  {#if me && error}
    <p class="mt-3 text-sm text-red-700 dark:text-red-400" role="status">
      {error}
    </p>
  {/if}
</PageColumn>
