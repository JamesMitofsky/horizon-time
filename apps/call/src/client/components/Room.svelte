<script lang="ts">
  // One room, at `/r/<slug>`: the pre-join screen, then the call, then
  // what ended it.
  import { isSlug } from "../../shared/ids.ts";
  import { refusalText } from "../api.ts";
  import { CallController } from "../controller.ts";
  import { supported } from "../media.ts";
  import CallView from "./CallView.svelte";
  import PreJoin, { type Joined } from "./PreJoin.svelte";
  import Unsupported from "./Unsupported.svelte";

  type Phase =
    | { kind: "prejoin" }
    | { kind: "call"; controller: CallController }
    | { kind: "over"; reason: string };

  const OVER_TEXT: Record<string, string> = {
    left: "You left the call.",
    ...refusalText,
  };
  /** Endings that rejoining can't undo. */
  const FINAL = ["removed", "ended", "not-found", "closed", "budget"];

  const match = location.pathname.match(/^\/r\/([^/]+)$/)?.[1];
  const slug = match && isSlug(match) ? match : null;

  let phase = $state.raw<Phase>({ kind: "prejoin" });

  $effect(() => {
    if (phase.kind !== "call") return;
    const c = phase.controller;
    const unsubscribe = c.subscribe(() => {
      const s = c.getSnapshot().signal;
      if (s.kind === "ended") {
        c.dispose();
        // `refused:full` and the like: the code before the colon.
        phase = { kind: "over", reason: s.reason.split(":").pop()! };
      }
    });
    // Leaving the page leaves the call.
    const onUnload = () => c.leave();
    addEventListener("pagehide", onUnload);
    return () => {
      unsubscribe();
      removeEventListener("pagehide", onUnload);
    };
  });

  function join(j: Joined) {
    phase = {
      kind: "call",
      controller: new CallController(
        slug!,
        j.guestName,
        j.grant,
        j.local,
        j.choice,
      ),
    };
  }
</script>

{#if !supported()}
  <Unsupported />
{:else if !slug}
  <main class="page narrow">
    <h1>{refusalText["not-found"]}</h1>
  </main>
{:else if phase.kind === "prejoin"}
  <PreJoin {slug} onJoin={join} />
{:else if phase.kind === "call"}
  <CallView controller={phase.controller} {slug} />
{:else}
  <main class="page narrow">
    <h1>{OVER_TEXT[phase.reason] ?? "The call ended."}</h1>
    <div class="row">
      {#if !FINAL.includes(phase.reason)}
        <button class="primary" onclick={() => (phase = { kind: "prejoin" })}>
          Rejoin
        </button>
      {/if}
      <a class="button" href="/">Home</a>
    </div>
  </main>
{/if}
