/**
 * Prettier config. ESM because package.json sets `"type": "module"`.
 *
 * Formatting options are left at Prettier's defaults on purpose — the existing
 * codebase already matches them (double quotes, semicolons, 2-space indent), so
 * adopting Prettier is a near no-op on style and the config stays about plugins.
 *
 * @type {import("prettier").Config}
 */
export default {
  plugins: [
    // Adds the `astro` parser/printer. Without it Prettier has no idea what a
    // `.astro` file is.
    "prettier-plugin-astro",
    // Same for `.svelte`. Reads `svelte.config.js` for preprocessors.
    "prettier-plugin-svelte",
    // MUST stay last: it wraps whatever printer ran before it in order to sort
    // Tailwind classes. Any plugin listed after it never sees the output.
    "prettier-plugin-tailwindcss",
  ],

  // Tailwind v4 has no JS config file — the plugin learns the theme (and any
  // custom utilities) by reading the CSS entry point that does
  // `@import "tailwindcss"`. Same file the VS Code extension is pointed at.
  tailwindStylesheet: "./apps/web/src/styles/global.css",

  // `class` and `className` are sorted out of the box. Astro's `class:list`
  // is a separate attribute the plugin doesn't know about by default.
  tailwindAttributes: ["class:list"],

  // Never reflow prose. Markdown keeps its author line breaks, which keeps
  // content diffs readable.
  proseWrap: "preserve",

  overrides: [
    { files: "*.astro", options: { parser: "astro" } },
    { files: "*.svelte", options: { parser: "svelte" } },
    // The call service's stylesheet imports the site's and adds its own
    // utilities, which the site's doesn't know to sort.
    {
      files: "apps/call/**",
      options: { tailwindStylesheet: "./apps/call/src/client/styles.css" },
    },
  ],
};
