/**
 * A Vite plugin for scripts that have to run before the page is painted.
 *
 * Astro bundles a page's `<script>`s into modules, which the browser fetches
 * and runs after it has parsed the page — fine for everything but a script
 * whose whole point is to act before the first paint, such as the sky's
 * guess (lib/sky-guess-inline.ts). Astro's `is:inline` scripts do run as the
 * head is parsed, but it leaves their source as written: no imports, no
 * TypeScript, nothing from node_modules.
 *
 * This plugin gives such a script both: importing a module with
 * `?inline-script` bundles it and its imports into one minified, immediately
 * invoked script, as a string, which the page writes into an inline
 * `<script>`. Bundled with esbuild on its own, as a browser script with no
 * module scope to lean on, so nothing of Vite's own output (module preloads,
 * `import.meta`) ends up in it. Every file the bundle read is watched, so an
 * edit to the sky in dev re-bundles the guess.
 */
import path from "node:path";
import { build } from "esbuild";

const QUERY = "?inline-script";

/** @param {{ target: string[] }} options The browsers the script is built
    for, as esbuild names them — the same list the site's CSS is built for. */
export default function inlineScript({ target }) {
  return {
    name: "inline-script",
    enforce: "pre",
    async resolveId(source, importer) {
      if (!source.endsWith(QUERY)) return null;
      const resolved = await this.resolve(
        source.slice(0, -QUERY.length),
        importer,
        { skipSelf: true },
      );
      return resolved && resolved.id + QUERY;
    },
    async load(id) {
      if (!id.endsWith(QUERY)) return null;
      const entry = id.slice(0, -QUERY.length);
      const result = await build({
        entryPoints: [entry],
        bundle: true,
        minify: true,
        format: "iife",
        platform: "browser",
        target,
        write: false,
        metafile: true,
        legalComments: "none",
        logLevel: "silent",
      });
      for (const input of Object.keys(result.metafile.inputs)) {
        this.addWatchFile(path.resolve(input));
      }
      return `export default ${JSON.stringify(result.outputFiles[0].text)};`;
    },
  };
}
