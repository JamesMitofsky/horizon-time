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

{#if !me}
  <main class="page narrow">{error ?? "Loading…"}</main>
{:else}
  <main class="page narrow">
    <h1>Video calls</h1>
    {#if me.user}
      <p>Signed in as {me.user.name}.</p>
      <div class="row">
        <button class="primary" onclick={newCall}>New call</button>
        <button onclick={() => void signOut().then(load)}>Sign out</button>
      </div>
    {:else}
      <p>Anyone with a call's link can join it, no account needed.</p>
      <div class="row">
        <button class="primary" onclick={newCall}>New call</button>
      </div>
      {#if me.providers.length || me.devLogin}
        <p class="muted">
          Signing in is optional. Without it, you're the host only in this
          browser.
        </p>
        <div class="row">
          {#each me.providers as p (p)}
            <a class="button" href={`/api/auth/${p}/start?next=/`}>
              Sign in with {PROVIDER_NAMES[p]}
            </a>
          {/each}
        </div>
        {#if me.devLogin}
          <form class="row" onsubmit={signInLocally}>
            <input placeholder="Local sign-in name" bind:value={devName} />
            <button type="submit">Sign in locally</button>
          </form>
        {/if}
      {/if}
    {/if}
    {#if error}<p class="error">{error}</p>{/if}
  </main>
{/if}
