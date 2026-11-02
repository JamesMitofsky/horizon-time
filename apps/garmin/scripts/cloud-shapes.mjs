/**
 * Writes source/CloudShapes.mc: the outline of each of the site's cloud
 * images (apps/web/src/assets/sky/cloud-*.webp), traced, for the watch face
 * to fill. Run it again whenever those images change, and commit what it
 * writes.
 *
 *   pnpm garmin-clouds
 *
 * The face can't fade an image by an amount it chooses, and a cloud's
 * opacity changes through the day (Sky.Scene.clouds), but it can fill a
 * polygon in a colour with any alpha. So each cloud is drawn as its image's
 * silhouette in two tones, as the watercolour is shaded: the whole outline
 * in the average of its darker half of pixels, its underside, then the
 * outline drawn in a little and raised in the average of its lighter half,
 * its body, so the shade shows along the bottom. Each is at the image's
 * average opacity within the outline times the cloud's own. A polygon
 * takes at most 64 points on the watch, so each outline is simplified to
 * fit, keeping the bumps along its top that make it read as a cloud.
 *
 * It reads the images with sharp, which the site already depends on, so it
 * resolves sharp from apps/web rather than adding it here.
 */
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const sharp = createRequire(here("../../web/package.json"))("sharp");

const IMAGES = ["cloud-1", "cloud-3"];
const IMAGE_DIR = here("../../web/src/assets/sky/");
const OUT = here("../source/CloudShapes.mc");
/** The width each image is traced at, in pixels: fine enough that the
    outline's bumps survive, coarse enough to trace quickly. */
const TRACE_WIDTH = 400;
/** A pixel at least this opaque, of 255, is inside the cloud. Half: the
    middle of its soft edge. */
const INSIDE_ALPHA = 128;
/** The most points an outline keeps, under the watch's 64 a polygon. */
const MAX_POINTS = 60;

async function trace(name) {
  const { data, info } = await sharp(`${IMAGE_DIR}${name}.webp`)
    .ensureAlpha()
    .resize({ width: TRACE_WIDTH })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const alpha = (x, y) =>
    x < 0 || y < 0 || x >= width || y >= height
      ? 0
      : data[(y * width + x) * 4 + 3];
  const inside = (x, y) => alpha(x, y) >= INSIDE_ALPHA;

  // The pixels within the outline, and the opacity there.
  const pixels = [];
  let opacity = 0;
  let start = null;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!inside(x, y)) continue;
      const i = (y * width + x) * 4;
      const [r, g, b, a] = data.subarray(i, i + 4);
      pixels.push({
        r,
        g,
        b,
        a: a / 255,
        lightness: 0.2126 * r + 0.7152 * g + 0.0722 * b,
      });
      opacity += a / 255;
      start ??= [x, y];
    }
  }
  if (!start) throw new Error(`${name} has no opaque pixels`);

  // Each half's colour, weighted by each pixel's alpha, as the site's
  // image composites.
  pixels.sort((p, q) => p.lightness - q.lightness);
  const half = Math.floor(pixels.length / 2);
  const average = (some) => {
    const weight = some.reduce((sum, p) => sum + p.a, 0);
    const channel = (key) =>
      Math.round(some.reduce((sum, p) => sum + p[key] * p.a, 0) / weight)
        .toString(16)
        .padStart(2, "0");
    return `0x${channel("r")}${channel("g")}${channel("b")}`;
  };

  const outline = simplify(boundary(inside, start), MAX_POINTS);
  return {
    name,
    // As fractions of the image's width, both ways, since the site sizes a
    // cloud by its width and keeps the image's proportions.
    outline: outline.map(([x, y]) => [x / width, y / width]),
    shade: average(pixels.slice(0, half)),
    light: average(pixels.slice(half)),
    opacity: opacity / pixels.length,
  };
}

/** The outer boundary of the shape `start` is the topmost-leftmost pixel of,
    traced clockwise by Moore neighbour tracing, as pixel corners' centres. */
function boundary(inside, start) {
  // The eight neighbours, clockwise from west.
  const around = [
    [-1, 0],
    [-1, -1],
    [0, -1],
    [1, -1],
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 1],
  ];
  const points = [start];
  let [x, y] = start;
  // Entered from the west, which is outside: start looking from there.
  let from = 0;
  for (let steps = 0; steps < 1e6; steps++) {
    let found = false;
    for (let k = 0; k < 8; k++) {
      const d = (from + k) % 8;
      const nx = x + around[d][0];
      const ny = y + around[d][1];
      if (inside(nx, ny)) {
        x = nx;
        y = ny;
        // Look next from the neighbour before the one just stepped to,
        // turned back by the move: the last outside pixel seen.
        from = (d + 6) % 8;
        found = true;
        break;
      }
    }
    if (!found || (x === start[0] && y === start[1])) break;
    points.push([x, y]);
  }
  return points;
}

/** Douglas–Peucker on a closed outline, loosened until it keeps at most
    `max` points. */
function simplify(points, max) {
  for (let tolerance = 0.5; ; tolerance *= 1.15) {
    // Split the ring at its first point and the point farthest from it.
    let far = 0;
    let farthest = 0;
    points.forEach(([x, y], i) => {
      const d = Math.hypot(x - points[0][0], y - points[0][1]);
      if (d > farthest) {
        farthest = d;
        far = i;
      }
    });
    const kept = [
      ...douglasPeucker(points.slice(0, far + 1), tolerance).slice(0, -1),
      ...douglasPeucker([...points.slice(far), points[0]], tolerance).slice(
        0,
        -1,
      ),
    ];
    if (kept.length <= max) return kept;
  }
}

function douglasPeucker(points, tolerance) {
  if (points.length < 3) return points;
  const [ax, ay] = points[0];
  const [bx, by] = points.at(-1);
  const length = Math.hypot(bx - ax, by - ay) || 1;
  let index = 0;
  let distance = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const [px, py] = points[i];
    const d = Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / length;
    if (d > distance) {
      distance = d;
      index = i;
    }
  }
  if (distance <= tolerance) return [points[0], points.at(-1)];
  return [
    ...douglasPeucker(points.slice(0, index + 1), tolerance).slice(0, -1),
    ...douglasPeucker(points.slice(index), tolerance),
  ];
}

const shapes = await Promise.all(IMAGES.map(trace));
const number = (v) => `${+v.toFixed(4)}`;
const source = `// Generated by apps/garmin/scripts/cloud-shapes.mjs (pnpm garmin-clouds)
// from the site's cloud images, apps/web/src/assets/sky. Do not edit.
import Toybox.Lang;

// Each cloud image as the face draws it: its traced outline, as [x, y]
// fractions of the image's width from its top-left corner, the average
// colours of its darker and lighter halves, and its average opacity within
// the outline.
module CloudShapes {
${shapes
  .map(
    (s) => `    // ${s.name}.webp
    const ${constant(s.name)}_OUTLINE = [
${s.outline.map(([x, y]) => `        [${number(x)}, ${number(y)}]`).join(",\n")}
    ] as Array<Array<Float>>;
    const ${constant(s.name)}_SHADE = ${s.shade};
    const ${constant(s.name)}_LIGHT = ${s.light};
    const ${constant(s.name)}_OPACITY = ${number(s.opacity)};`,
  )
  .join("\n\n")}

    // The outline of the image Sky.Cloud.image names.
    function outline(image as String) as Array<Array<Float>> {
${shapes.map((s, i) => `        ${i ? "} else " : ""}if (image.equals("${s.name}")) {\n            return ${constant(s.name)}_OUTLINE;`).join("\n")}
        }
        throw new Lang.InvalidValueException("No cloud image " + image);
    }

    // The colour of its underside, its darker half.
    function shade(image as String) as Number {
${shapes.map((s, i) => `        ${i ? "} else " : ""}if (image.equals("${s.name}")) {\n            return ${constant(s.name)}_SHADE;`).join("\n")}
        }
        throw new Lang.InvalidValueException("No cloud image " + image);
    }

    // The colour of its body, its lighter half.
    function light(image as String) as Number {
${shapes.map((s, i) => `        ${i ? "} else " : ""}if (image.equals("${s.name}")) {\n            return ${constant(s.name)}_LIGHT;`).join("\n")}
        }
        throw new Lang.InvalidValueException("No cloud image " + image);
    }

    function opacity(image as String) as Float {
${shapes.map((s, i) => `        ${i ? "} else " : ""}if (image.equals("${s.name}")) {\n            return ${constant(s.name)}_OPACITY;`).join("\n")}
        }
        throw new Lang.InvalidValueException("No cloud image " + image);
    }
}
`;

function constant(name) {
  return name.toUpperCase().replace(/-/g, "_");
}

writeFileSync(OUT, source);
console.log(
  `Wrote source/CloudShapes.mc: ${shapes.map((s) => `${s.name}, ${s.outline.length} points, ${s.shade} under ${s.light} at ${number(s.opacity)}`).join("; ")}.`,
);
