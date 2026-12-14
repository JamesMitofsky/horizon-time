<script lang="ts">
  // Shows the password form until it's answered, then its children. It
  // stands in front of the home page, where calls are made, and not in
  // front of a call's link, which anyone can join.
  import type { Snippet } from "svelte";
  import { unlock, unlocked } from "../gate.ts";

  let { children }: { children: Snippet } = $props();

  let open = $state(unlocked());
  let password = $state("");
  let wrong = $state(false);
  let checking = $state(false);

  function submit(e: SubmitEvent) {
    e.preventDefault();
    checking = true;
    void unlock(password).then((ok) => {
      checking = false;
      wrong = !ok;
      if (ok) open = true;
    });
  }
</script>

{#if open}
  {@render children()}
{:else}
  <main class="page narrow">
    <h1>Video calls</h1>
    <p>Starting calls is in a private beta. Enter the password to continue.</p>
    <form class="row" onsubmit={submit}>
      <!-- svelte-ignore a11y_autofocus -->
      <input
        type="password"
        placeholder="Password"
        autocomplete="current-password"
        autocapitalize="none"
        autofocus
        bind:value={password}
        oninput={() => (wrong = false)}
      />
      <button type="submit" class="primary" disabled={checking}>
        Continue
      </button>
    </form>
    {#if wrong}<p class="error">That password isn't right.</p>{/if}
  </main>
{/if}
