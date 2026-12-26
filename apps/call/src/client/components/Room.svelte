<script lang="ts">
  // One room, at `/r/<slug>`: the pre-join screen, then the call, then
  // what ended it.
  import { isSlug } from "../../shared/ids.ts";
  import { refusalText } from "../api.ts";
  import { CallController } from "../controller.ts";
  import { supported } from "../media.ts";
  import CallView from "./CallView.svelte";
  import PageColumn from "./PageColumn.svelte";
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

  /** What ended the call, from the signal's `kind:detail` (`refused:full`,
      `closed:expired`, `left`): the detail where there's something to say
      about it, else the kind. Taking the detail alone read `closed:expired`
      as `expired`, which has no words of its own and isn't final, so an
      expired call offered to rejoin. */
  function overReason(ended: string): string {
    const [kind = ended, detail] = ended.split(":");
    return detail !== undefined && Object.hasOwn(OVER_TEXT, detail)
      ? detail
      : kind;
  }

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
        phase = { kind: "over", reason: overReason(s.reason) };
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

  function join(slug: string, j: Joined) {
    phase = {
      kind: "call",
      controller: new CallController(
        slug,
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
  <PageColumn heading={refusalText["not-found"] ?? "There's no call here."} />
{:else if phase.kind === "prejoin"}
  <PreJoin {slug} onJoin={(j) => join(slug, j)} />
{:else if phase.kind === "call"}
  <CallView controller={phase.controller} />
{:else}
  <PageColumn heading={OVER_TEXT[phase.reason] ?? "The call ended."}>
    <div class="flex flex-wrap items-center gap-2">
      {#if !FINAL.includes(phase.reason)}
        <button
          class="button-main"
          onclick={() => (phase = { kind: "prejoin" })}
        >
          Rejoin
        </button>
      {/if}
      <a class="button-secondary" href="/">Home</a>
    </div>
  </PageColumn>
{/if}
