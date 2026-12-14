<script lang="ts">
  // A device's picker, drawn as the site draws a select inside a field
  // (apps/web's HorizonTimeField.svelte): the native select, unstyled, over
  // the field's box, with the site's chevron.
  import { ChevronDown } from "@lucide/svelte";

  let {
    label,
    devices,
    value,
    onChange,
  }: {
    label: string;
    devices: MediaDeviceInfo[];
    value: string;
    onChange: (id: string) => void;
  } = $props();
</script>

{#if devices.length}
  <label class="flex flex-col gap-1.5">
    <span class="text-xs font-semibold text-gray-500 dark:text-gray-400">
      {label}
    </span>
    <span class="relative flex field items-center">
      <select
        class="w-full min-w-0 cursor-pointer appearance-none truncate bg-transparent pr-5"
        {value}
        onchange={(e) => onChange(e.currentTarget.value)}
      >
        <option value="">System default</option>
        {#each devices.filter((d) => d.deviceId !== "default") as d (d.deviceId)}
          <option value={d.deviceId}>{d.label || d.deviceId.slice(0, 8)}</option
          >
        {/each}
      </select>
      <ChevronDown
        size={14}
        class="pointer-events-none absolute right-3"
        aria-hidden="true"
      />
    </span>
  </label>
{/if}
