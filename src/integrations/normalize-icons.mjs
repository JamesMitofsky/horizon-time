import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { optimize } from "svgo";

// Runs SVGO over src/assets/icons before Astro reads it, and writes the result
// back to disk. The icons are meant to be edited in a vector editor, and every
// editor saves things Astro cannot use: Inkscape writes an XML prolog, a
// <sodipodi:namedview>, its own namespaces, and — the one that actually breaks
// the build — a root <svg> with a viewBox but no width/height. Astro's SVG
// import needs intrinsic dimensions to treat the file as an image, so a plain
// round-trip through Inkscape fails the build with [NoImageMetadata].
//
// It also restates every icon's intrinsic height at one standard value, so the
// set stays interchangeable no matter what an editor or a stock download wrote.
//
// Cleaning here rather than in a README instruction is the point: the editor is
// allowed to write whatever it likes, and the tree is normalised before anyone
// has to notice. It also keeps the browser payload honest, because Astro inlines
// these files verbatim into every page that renders the header — editor cruft
// left in the source would ship on all 45 of them.
//
// Written back in place rather than transformed in memory so the cleanup shows
// up in `git diff`: the file Astro reads is the file on disk, and a surprising
// SVGO result is visible rather than invisible.

const ICONS_DIR = "src/assets/icons/";

// Plain preset-default. SVGO 4 dropped `removeViewBox` from it, so the viewBox
// is kept without asking — and asking is worse than pointless: overriding a
// plugin the preset no longer contains makes SVGO warn on every file, on every
// build. What the preset does for us is the real work: removeDoctype,
// removeXMLProcInst, removeComments, removeMetadata, removeEditorsNSData,
// removeUselessDefs, cleanupIds.
const SVGO_CONFIG = { multipass: true, plugins: ["preset-default"] };

// Every icon in this directory declares the same intrinsic height, and a width
// that follows its own drawing. 24 is the grid the mainstream icon sets use —
// Lucide, Heroicons, Material — so a future icon lifted from any of them already
// agrees with these, and one drawn by hand has an obvious number to draw on.
//
// This is what makes the set interchangeable. The viewBox stays whatever the
// artwork measures — often nowhere near 24, and for the acorn it sits at a large
// negative origin — because the intrinsic size and the coordinate system are
// different things. Rewriting the height here means no editor, and no exporter,
// can put one icon on a different scale from the rest.
const STANDARD_HEIGHT = 24;

/**
 * Restate the root <svg>'s width/height from its viewBox at the standard
 * height. Also covers the editor that saves no width/height at all, which is
 * the case Astro's SVG import fails on.
 */
const withStandardSize = (svg) => {
  const root = svg.match(/<svg\b[^>]*>/)?.[0];
  if (!root) return svg;

  const viewBox = root.match(/viewBox="([^"]+)"/)?.[1];
  const [, , w, h] = (viewBox?.trim().split(/[\s,]+/) ?? []).map(Number);
  if (!w || !h) return svg;

  const width = +((STANDARD_HEIGHT * w) / h).toFixed(3);

  // Rewritten in place rather than stripped and re-appended. Re-appending moves
  // the attributes to the end of the tag, SVGO's own output puts them before the
  // viewBox, and the two orders then alternate — a file that differs every pass
  // is a file rewritten on every build, for no change anyone asked for.
  const sized = /\swidth="/.test(root)
    ? root
        .replace(/\swidth="[^"]*"/, ` width="${width}"`)
        .replace(/\sheight="[^"]*"/, ` height="${STANDARD_HEIGHT}"`)
    : `${root.slice(0, -1)} width="${width}" height="${STANDARD_HEIGHT}">`;

  return svg.replace(root, sized);
};

/** Returns true when the file was rewritten. */
const normalizeFile = (file, logger) => {
  const before = fs.readFileSync(file, "utf8");

  let after;
  try {
    after = withStandardSize(
      optimize(before, { path: file, ...SVGO_CONFIG }).data,
    );
  } catch (error) {
    // A malformed save should say which file and why, not fail later as a
    // missing-metadata error pointing at the same path with no explanation.
    logger.error(`could not parse ${path.basename(file)}: ${error.message}`);
    return false;
  }

  if (after === before) return false;
  fs.writeFileSync(file, after);
  return true;
};

const normalizeAll = (dir, logger) => {
  if (!fs.existsSync(dir)) return;

  const cleaned = fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(".svg"))
    .filter((name) => normalizeFile(path.join(dir, name), logger));

  if (cleaned.length) logger.info(`normalized ${cleaned.join(", ")}`);
};

export default function normalizeIcons() {
  let dir;

  return {
    name: "normalize-icons",
    hooks: {
      // Before Astro's asset pipeline reads anything, for both `dev` and
      // `build` — this hook is the only one that runs early enough in both.
      "astro:config:setup": ({ config, logger }) => {
        dir = fileURLToPath(new URL(ICONS_DIR, config.root));
        normalizeAll(dir, logger);
      },

      // A save mid-session gets the same treatment, so the dev server does not
      // start throwing [NoImageMetadata] the first time an icon is edited.
      // Writing the file back re-triggers this handler; the second pass is a
      // no-op because SVGO is idempotent and `normalizeFile` skips the write
      // when nothing changed, so it settles rather than looping.
      "astro:server:setup": ({ server, logger }) => {
        server.watcher.on("change", (file) => {
          if (file.startsWith(dir) && file.endsWith(".svg"))
            normalizeFile(file, logger);
        });
      },
    },
  };
}
