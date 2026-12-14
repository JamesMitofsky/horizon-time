<script lang="ts">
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
  <label>
    {label}
    <select {value} onchange={(e) => onChange(e.currentTarget.value)}>
      <option value="">System default</option>
      {#each devices.filter((d) => d.deviceId !== "default") as d (d.deviceId)}
        <option value={d.deviceId}>{d.label || d.deviceId.slice(0, 8)}</option>
      {/each}
    </select>
  </label>
{/if}
