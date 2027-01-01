<script lang="ts">
  // The home page, where calls are made, in a browser that can make them.
  import { supported } from "../media.ts";
  import Home from "./Home.svelte";
  import Unsupported from "./Unsupported.svelte";
</script>

{#if !supported()}
  <Unsupported />
{:else}
  <Home />
{/if}
