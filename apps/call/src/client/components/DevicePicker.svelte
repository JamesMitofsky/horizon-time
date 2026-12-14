<script lang="ts">
  // A device's picker, drawn as the site draws a select inside a field
  // (apps/web's HorizonTimeField.svelte): the native select, unstyled, over
  // the field's box, with the site's chevron. It sits beside its device's
  // button, which says what it picks, so it writes no label of its own and
  // takes the rest of the row.
  import { ChevronDown } from "@lucide/svelte";

  let {
    label,
    devices,
    value,
    onChange,
  }: {
    /** What's picked, named to the select, since nothing is written. */
    label: string;
    devices: MediaDeviceInfo[];
    value: string;
    onChange: (id: string) => void;
  } = $props();
</script>

{#if devices.length}
  <span class="relative flex field min-w-0 flex-1 items-center">
    <select
      class="w-full min-w-0 cursor-pointer appearance-none truncate bg-transparent pr-5"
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
      size={14}
      class="pointer-events-none absolute right-3"
      aria-hidden="true"
    />
  </span>
{/if}
