<script lang="ts">
  import { onDestroy } from "svelte";
  import { Check, Share, X } from "@lucide/svelte";

  let {
    url,
    title,
    name = "Share",
  }: {
    /** The absolute link to share, or null while there is nothing whole to
        share — the button is disabled until there is. */
    url: string | null;
    /** What a share sheet names the link as. */
    title?: string;
    /** What the button says on hover, where "Share" alone wouldn't say
        what is shared. */
    name?: string;
  } = $props();

  /** How long the copied (or failed) mark stays up before the button reads as
      itself again. */
  const CONFIRM_MS = 2000;

  let status = $state<"idle" | "copied" | "failed">("idle");
  let reset: ReturnType<typeof setTimeout> | undefined;

  const show = (next: typeof status) => {
    clearTimeout(reset);
    status = next;
    reset = setTimeout(() => (status = "idle"), CONFIRM_MS);
  };

  /* The system share sheet where there is one, since it reaches the apps a
     link is actually sent through; the clipboard everywhere else. Dismissing
     the sheet is the reader changing their mind, not a failure, so it falls
     back to nothing. */
  async function share() {
    if (!url) return;
    if (navigator.share) {
      try {
        await navigator.share({ url, title });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError")
          return;
        // Any other refusal (no user activation left, a blocked origin) falls
        // through to copying, so the button still does something.
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      show("copied");
    } catch {
      show("failed");
    }
  }

  const label = $derived(
    status === "copied"
      ? "Link copied"
      : status === "failed"
        ? "Couldn't copy"
        : "Share",
  );

  onDestroy(() => clearTimeout(reset));
</script>

<!-- Wide enough for its longest label, so it doesn't change size as the
     label changes and shift the heading beside it. -->
<button
  type="button"
  class="button-primary min-w-34"
  onclick={share}
  disabled={!url}
  title={name}
>
  {#if status === "copied"}
    <Check size={16} aria-hidden="true" />
  {:else if status === "failed"}
    <X size={16} aria-hidden="true" />
  {:else}
    <Share size={16} aria-hidden="true" />
  {/if}
  <span aria-live="polite">{label}</span>
</button>
