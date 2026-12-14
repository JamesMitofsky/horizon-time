<script lang="ts">
  // A page of the service, set as the site sets one (apps/web's
  // SitePage.astro): its title, if it has one, in Bitter over the site's
  // column. The site's nav sits above its pages; there's none here, so the
  // column starts lower by about its height. Its content mounts in the browser (every page is
  // `client:only`), so it fades in (`appear`) rather than landing.
  import type { Snippet } from "svelte";

  let {
    heading,
    wide = false,
    children,
  }: {
    heading?: string;
    /** Wider than the site's reading column: the pre-join screen, where a
        camera's preview sits beside the setup. */
    wide?: boolean;
    children?: Snippet;
  } = $props();
</script>

<div
  class={[
    "flex flex-1 flex-col pt-16 pb-10 appear md:pt-24",
    wide ? "mx-auto w-full max-w-5xl px-5" : "page-column",
  ]}
>
  <div class={["mx-auto flex w-full flex-1 flex-col", wide ? "" : "max-w-2xl"]}>
    {#if heading}
      <h1 class="mb-8 font-bitter tracking-tight text-pretty">{heading}</h1>
    {/if}
    {@render children?.()}
  </div>
</div>
