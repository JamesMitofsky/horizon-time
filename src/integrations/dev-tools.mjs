// Pages for working on the site rather than reading it. Injected only under
// `astro dev`, so a production build has no route to them at all. A dev-only
// page that checked the environment and 404'd would still be built, bundled
// and deployed, waiting for the check to be wrong.
export default function devTools() {
  return {
    name: "dev-tools",
    hooks: {
      "astro:config:setup": ({ command, injectRoute }) => {
        if (command !== "dev") return;
        // How a shared Horizon Time moment previews in chat apps.
        injectRoute({
          pattern: "/dev/og-preview",
          entrypoint: new URL("../dev/og-preview.astro", import.meta.url),
          prerender: false,
        });
      },
    },
  };
}
