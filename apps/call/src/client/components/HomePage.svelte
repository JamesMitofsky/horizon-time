<script lang="ts">
  // The home page: the password gate, then where calls are made. Home
  // mounts only once the gate opens, so it asks the API nothing before.
  import { supported } from "../media.ts";
  import Gate from "./Gate.svelte";
  import Home from "./Home.svelte";
  import Unsupported from "./Unsupported.svelte";
</script>

{#if !supported()}
  <Unsupported />
{:else}
  <Gate><Home /></Gate>
{/if}
