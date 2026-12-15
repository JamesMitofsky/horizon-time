<script lang="ts">
  // The page's sky (apps/web's PageSky.svelte): now where the reader is, or,
  // while a call claims it, the call's own moment (call-sky.svelte.ts).
  // PageSky takes a change of moment as a new prop and eases into it, so
  // someone joining or leaving moves the sky rather than cutting it.
  import PageSky from "@horizon-time/web/components/PageSky.svelte";
  import { callSky } from "../call-sky.svelte.ts";
</script>

<PageSky source={callSky.moment ?? "now"} />
