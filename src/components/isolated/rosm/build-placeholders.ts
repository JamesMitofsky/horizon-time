/**
 * Renders the first frame of the exhibit's map, once, at build time:
 *
 *   pnpm map:placeholders:exhibit
 *
 * Writes `./placeholders.generated.ts` — one base64 data URI per breakpoint —
 * which `MapFrame.astro` shows the instant the page paints and dissolves once
 * the live map reports its first paint. Re-run after any change to `frames.ts`;
 * the output is committed.
 *
 * Lifted from the rosm monorepo's `scripts/build-map-placeholders.ts` (the same
 * script the surrounding site now runs for its own maps) and narrowed to this
 * one frame. It lives inside the snippet rather than in `scripts/` because a
 * snippet is meant to be a self-contained artifact: it imports `./frames` and
 * npm packages and nothing else, which is exactly the rule the boundary check
 * enforces on everything in this directory.
 *
 * Why this exists: nothing else on the critical path can beat the engine. Even
 * with the style bundled, a tile cannot be drawn until ~1MB of MapLibre has been
 * fetched *and* parsed, and this map is behind a lazily-imported island, so that
 * download does not begin until the exhibit is scrolled near. An image is
 * subject to none of that — it is in the HTML, on screen in the first paint, and
 * the real map slides in underneath it.
 *
 * Alignment is the whole game. The image covers exactly the ground the map's
 * opening view frames, so `object-fit: cover`ing it into the frame puts a CSS
 * pixel of image over roughly the ground a CSS pixel of live map covers. Get
 * this wrong and the dissolve reads as a jump. See `frames.ts` for the geometry
 * both sides read.
 *
 * Source is CARTO's raster Voyager, the raster twin of the Voyager-derived
 * vector style the live map renders, so the two agree on palette and land/water
 * shape. Both are OpenStreetMap data; the map's own AttributionControl carries
 * the OSM credit, and these are 160px-wide thumbnails, upscaled and softened, so
 * no labels survive into the page.
 *
 * Runs on Node's built-in TypeScript stripping — no loader, no build step. That
 * is the only reason this can import `frames.ts` directly, which is the point:
 * the geometry must not exist twice.
 */
import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import {
  BASEMAP_BACKGROUND,
  MAP_FRAMES,
  PLACEHOLDER_QUALITY,
  TILE_SIZE,
  placeholderSize,
  projectMercator,
  type MapFrameId,
  type MapFrameVariant,
} from "./frames.ts";

const here = dirname(fileURLToPath(import.meta.url));
const outFile = resolve(here, "placeholders.generated.ts");

/** CARTO's raster tiles are the classic 256px scheme. */
const RASTER_TILE = 256;
const RASTER_URL = (z: number, x: number, y: number) =>
  `https://basemaps.cartocdn.com/rastertiles/voyager/${z}/${x}/${y}.png`;

/**
 * How many zoom levels finer than strictly necessary to fetch the source tiles
 * — 4, so 16x. Buys alignment precision, not detail: the crop below is in whole
 * raster pixels, and at thumbnail scale one raster pixel at the minimum usable
 * zoom is worth tens of CSS pixels of the frame the image is stretched into, so
 * rounding the crop would throw the whole picture off by up to half of that.
 * The extra tiles are build-time only and the pixels are thrown away in the
 * resize.
 */
const OVERSAMPLE_BITS = 4;

/** Deepest zoom CARTO serves. Clamped so a deep frame loses alignment slack
 *  rather than failing the build on a wall of 404s. */
const MAX_RASTER_ZOOM = 20;

/**
 * How many tile requests may be in flight at once.
 *
 * The tile count grows with the square of PLACEHOLDER_WIDTH, so a frame is
 * hundreds of requests at any useful resolution. Firing them all at once does
 * not go faster — it exhausts the connection pool and CARTO starts timing out
 * the tail. Eight keeps the pipe full.
 */
const FETCH_CONCURRENCY = 8;
const FETCH_ATTEMPTS = 3;

async function fetchTile(z: number, x: number, y: number): Promise<Buffer> {
  const url = RASTER_URL(z, x, y);
  // A CDN dropping one request out of several hundred is ordinary; failing a
  // build over it is not. Backs off so a retry storm does not recreate the
  // congestion that caused the drop.
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`GET ${url} -> ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (error) {
      if (attempt >= FETCH_ATTEMPTS) throw error;
      await new Promise((r) => setTimeout(r, 250 * 2 ** (attempt - 1)));
    }
  }
}

/** Runs `worker` over `items`, at most {@link FETCH_CONCURRENCY} at a time. */
async function mapPooled<T>(
  items: T[],
  worker: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  const runners = Array.from(
    { length: Math.min(FETCH_CONCURRENCY, items.length) },
    async () => {
      while (next < items.length) {
        await worker(items[next++]);
      }
    },
  );
  await Promise.all(runners);
}

async function renderVariant(variant: MapFrameVariant) {
  const [lat, lon] = variant.center;
  const out = placeholderSize(variant);
  /** Scale from frame CSS pixels down to thumbnail pixels. */
  const scale = out.width / variant.frame.width;

  // The output's world is TILE_SIZE * scale * 2^zoom pixels around. The smallest
  // raster zoom whose own world covers that is where the final resize stops
  // having to upscale — derived rather than hardcoded because it moves with
  // `scale`. Then OVERSAMPLE_BITS more, for the crop precision above.
  const outputWorld = TILE_SIZE * scale * 2 ** variant.zoom;
  const rasterZoom = Math.min(
    MAX_RASTER_ZOOM,
    Math.ceil(variant.zoom + Math.log2((TILE_SIZE * scale) / RASTER_TILE)) +
      OVERSAMPLE_BITS,
  );
  const rasterWorld = RASTER_TILE * 2 ** rasterZoom;
  const shrink = outputWorld / rasterWorld;

  // The region to cut from the raster world, in raster pixels.
  const regionW = out.width / shrink;
  const regionH = out.height / shrink;
  const [cx, cy] = projectMercator(lon, lat);
  const left = cx * rasterWorld - regionW / 2;
  const top = cy * rasterWorld - regionH / 2;

  const x0 = Math.floor(left / RASTER_TILE);
  const x1 = Math.floor((left + regionW) / RASTER_TILE);
  const y0 = Math.floor(top / RASTER_TILE);
  const y1 = Math.floor((top + regionH) / RASTER_TILE);

  const coords: { x: number; y: number }[] = [];
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) coords.push({ x, y });
  }

  const tiles: { input: Buffer; left: number; top: number }[] = [];
  await mapPooled(coords, async ({ x, y }) => {
    const input = await fetchTile(rasterZoom, x, y);
    tiles.push({
      input,
      left: (x - x0) * RASTER_TILE,
      top: (y - y0) * RASTER_TILE,
    });
  });

  const mosaic = sharp({
    create: {
      width: (x1 - x0 + 1) * RASTER_TILE,
      height: (y1 - y0 + 1) * RASTER_TILE,
      channels: 3,
      background: BASEMAP_BACKGROUND,
    },
  })
    .composite(tiles)
    .png();

  const webp = await sharp(await mosaic.toBuffer())
    .extract({
      left: Math.round(left - x0 * RASTER_TILE),
      top: Math.round(top - y0 * RASTER_TILE),
      width: Math.round(regionW),
      height: Math.round(regionH),
    })
    .resize(out.width, out.height)
    .webp({ quality: PLACEHOLDER_QUALITY })
    .toBuffer();

  return {
    dataUri: `data:image/webp;base64,${webp.toString("base64")}`,
    bytes: webp.length,
    out,
  };
}

async function main() {
  const byId = new Map<
    MapFrameId,
    { media: string | null; dataUri: string }[]
  >();

  for (const [id, spec] of Object.entries(MAP_FRAMES) as [
    MapFrameId,
    (typeof MAP_FRAMES)[MapFrameId],
  ][]) {
    const shots: { media: string | null; dataUri: string }[] = [];
    for (const variant of spec.variants) {
      const { dataUri, bytes, out } = await renderVariant(variant);
      shots.push({ media: variant.media, dataUri });
      const label = variant.media ?? "(default)";
      console.log(
        `  ${id} ${label} — ${out.width}x${out.height}, ${(bytes / 1024).toFixed(1)}KB`,
      );
    }
    byId.set(id, shots);
  }

  const body = [...byId.entries()]
    .map(([id, shots]) => {
      const rows = shots
        .map(
          (s) =>
            `    { media: ${s.media === null ? "null" : JSON.stringify(s.media)}, src: ${JSON.stringify(s.dataUri)} },`,
        )
        .join("\n");
      return `  ${JSON.stringify(id)}: [\n${rows}\n  ],`;
    })
    .join("\n");

  writeFileSync(
    outFile,
    `// Generated by ./build-placeholders.ts — do not edit.
// Re-run \`pnpm map:placeholders:exhibit\` after any change to frames.ts.
import type { MapFrameId } from "./frames";

/**
 * The first frame of the map, per breakpoint, as an inline data URI.
 *
 * Inline rather than a file in \`public/\` because the whole point of this image
 * is to be on screen before anything else: a request for it competes with the
 * engine chunk it exists to cover for, and on a cold connection can lose. As a
 * data URI it arrives inside the HTML that references it, so there is no
 * request, no connection, and nothing to lose the race to.
 *
 * They are ${"`PLACEHOLDER_WIDTH`"}-wide thumbnails, magnified into the frame, which is why
 * that is affordable — see ./frames.
 */
export const MAP_PLACEHOLDERS: Record<MapFrameId, { media: string | null; src: string }[]> = {
${body}
};
`,
  );
  console.log(`wrote ${outFile}`);
}

await main();
