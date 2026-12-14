<script lang="ts">
  // The site's page sky, following `pageSky` (page-sky.svelte.ts), so the
  // call can take it away without a navigation.
  import PageSky from "@horizon-time/web/components/PageSky.svelte";
  import { pageSky } from "../page-sky.svelte.ts";
</script>

<PageSky source={pageSky.source} />
