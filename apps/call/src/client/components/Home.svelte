<script lang="ts">
  // The home page, and the beta's password gate on it: one button in the
  // middle of the page that opens a call, with the password over it until
  // this browser has given it once (gate.ts). The button answers the
  // password and opens the call in one press. The gate stands in front of
  // making a call and not in front of a call's link, which anyone can join.
  import { ApiError, createRoom, refusalText } from "../api.ts";
  import { unlock, unlocked } from "../gate.ts";
  import PageColumn from "./PageColumn.svelte";

  let open = $state(unlocked());
  let password = $state("");
  let wrong = $state(false);
  let busy = $state(false);
  let error = $state<string | null>(null);

  async function newCall(e: SubmitEvent) {
    e.preventDefault();
    error = null;
    busy = true;
    if (!open) {
      if (!(await unlock(password))) {
        wrong = true;
        busy = false;
        return;
      }
      open = true;
    }
    try {
      const { slug } = await createRoom();
      // Stays busy while the room's page loads, so a second press doesn't
      // open a second room.
      location.assign(`/r/${slug}`);
    } catch (err) {
      error =
        err instanceof ApiError
          ? (refusalText[err.message] ?? err.message)
          : String(err);
      busy = false;
    }
  }
</script>

<PageColumn>
  <form
    class="flex flex-1 flex-col items-center justify-center gap-3 text-center"
    onsubmit={newCall}
  >
    {#if !open}
      <!-- svelte-ignore a11y_autofocus -->
      <input
        type="password"
        class="field max-w-xs"
        placeholder="Password"
        autocomplete="current-password"
        autocapitalize="none"
        autofocus
        bind:value={password}
        oninput={() => (wrong = false)}
      />
    {/if}
    <button type="submit" class="button-glass" disabled={busy}>
      Open a Portal To Distant Horizons
    </button>
    {#if wrong || error}
      <p class="text-sm text-red-700 dark:text-red-400" role="status">
        {wrong ? "That password isn't right." : error}
      </p>
    {/if}
  </form>
</PageColumn>
