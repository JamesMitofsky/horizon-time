<script lang="ts">
  // A device's picker on the pre-join's list, sharing the row with its
  // device's toggle at its left: the native select, unstyled, filling the
  // rest of the row and naming the device picked, with a chevron at the
  // row's end. Before the browser has named any device, the row says what
  // it picks.
  import { ChevronDown } from "@lucide/svelte";

  let {
    label,
    devices,
    value,
    onChange,
  }: {
    /** What's picked: the select's name, and the row's words while there
        are no devices to list. */
    label: string;
    devices: MediaDeviceInfo[];
    value: string;
    onChange: (id: string) => void;
  } = $props();
</script>

{#if devices.length}
  <span class="relative flex min-w-0 flex-1">
    <select
      class="w-full min-w-0 cursor-pointer appearance-none truncate bg-transparent pr-10 pl-4 text-sm font-semibold transition-colors hover:bg-white/20 focus-visible:ring-2 focus-visible:ring-gray-400 focus-visible:outline-none focus-visible:ring-inset dark:hover:bg-white/5"
      aria-label={label}
      {value}
      onchange={(e) => onChange(e.currentTarget.value)}
    >
      <option value="">System default</option>
      {#each devices.filter((d) => d.deviceId !== "default") as d (d.deviceId)}
        <option value={d.deviceId}>{d.label || d.deviceId.slice(0, 8)}</option>
      {/each}
    </select>
    <ChevronDown
      size={16}
      class="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 opacity-60"
      aria-hidden="true"
    />
  </span>
{:else}
  <span class="flex flex-1 items-center pl-4 text-sm font-semibold"
    >{label}</span
  >
{/if}
