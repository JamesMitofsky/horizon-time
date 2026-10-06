<script lang="ts">
  /** A shared moment's wall-clock time where the viewer is, when that isn't
      what the sender's zone already says — the one part of a shared moment's
      page the server can't know. */
  let { at, timeZone }: { at: Date; timeZone: string } = $props();

  const OPTIONS: Intl.DateTimeFormatOptions = {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  };

  const viewerZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const local = $derived(at.toLocaleString(undefined, OPTIONS));
  /* Compared as the text it reads as rather than by zone name, so a viewer in
     a different zone on the same clock (Detroit for New York) isn't told the
     same time twice. */
  const same = $derived(
    local === at.toLocaleString(undefined, { ...OPTIONS, timeZone }),
  );
</script>

{#if !same}
  <p class="text-sm text-gray-500 dark:text-gray-400">
    <span class="font-semibold text-gray-700 tabular-nums dark:text-gray-300"
      >{local}</span
    >
    where you are ({viewerZone})
  </p>
{/if}
