<script lang="ts">
  // A device's picker on the pre-join's list, drawn as the row's title: the
  // native select, unstyled, naming the device picked, with a chevron at the
  // row's end, and a quieter line beneath it saying how the device stands.
  // Before the browser has named any device, the row's title is what it
  // picks.
  import { ChevronDown } from "@lucide/svelte";

  let {
    label,
    caption,
    devices,
    value,
    onChange,
  }: {
    /** What's picked: the select's name, and the title while there are no
        devices to list. */
    label: string;
    /** The line beneath, such as "Camera on". */
    caption: string;
    devices: MediaDeviceInfo[];
    value: string;
    onChange: (id: string) => void;
  } = $props();
</script>

<span class="relative flex min-w-0 flex-1 flex-col">
  {#if devices.length}
    <select
      class="w-full min-w-0 cursor-pointer appearance-none truncate rounded bg-transparent pr-7 text-sm font-semibold focus-visible:ring-2 focus-visible:ring-gray-400 focus-visible:outline-none"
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
      class="pointer-events-none absolute top-1/2 right-0 -translate-y-1/2 opacity-60"
      aria-hidden="true"
    />
  {:else}
    <span class="text-sm font-semibold">{label}</span>
  {/if}
  <span class="truncate text-xs text-ink/60">{caption}</span>
</span>
