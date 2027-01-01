/**
 * Renders the App Store artwork into the committed folders `src/frames.ts`
 * names (`assets/`, and `still-unfinished-marketing-assets/` for what's
 * not ready): every still as a PNG with no alpha channel, as App Store
 * Connect asks, and with `--video` the App Preview, frame by frame, encoded
 * by ffmpeg to Apple's specification. `out/` holds only the page it draws
 * on and a small WebP of each still for looking through.
 *
 *   pnpm app-store                  # every still
 *   pnpm app-store iphone-6.9       # only files whose path contains this
 *   pnpm app-store --video          # the App Preview too
 */
import { build } from "esbuild";
import { chromium } from "playwright";
import sharp from "sharp";
import { spawn } from "node:child_process";
import { mkdir, writeFile, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "out");
const STAGE = join(OUT, ".stage");

const args = process.argv.slice(2);
const withVideo = args.includes("--video");
const onlyVideo = args.includes("--only-video");
const filters = args.filter((a) => !a.startsWith("--"));

const font = (specifier: string) =>
  pathToFileURL(fileURLToPath(import.meta.resolve(specifier))).href;
const FONTS = `
@font-face { font-family: "Inter"; font-weight: 100 900; src: url(${font("@fontsource-variable/inter/files/inter-latin-wght-normal.woff2")}) format("woff2"); }
@font-face { font-family: "Source Serif"; font-weight: 200 900; src: url(${font("@fontsource-variable/source-serif-4/files/source-serif-4-latin-wght-normal.woff2")}) format("woff2"); }
@font-face { font-family: "Instrument Serif"; src: url(${font("@fontsource/instrument-serif/files/instrument-serif-latin-400-normal.woff2")}) format("woff2"); }
@font-face { font-family: "Instrument Serif"; font-style: italic; src: url(${font("@fontsource/instrument-serif/files/instrument-serif-latin-400-italic.woff2")}) format("woff2"); }
@font-face { font-family: "Plex Mono"; font-weight: 400; src: url(${font("@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2")}) format("woff2"); }
@font-face { font-family: "Plex Mono"; font-weight: 500; src: url(${font("@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2")}) format("woff2"); }
`;

async function stage() {
  await mkdir(STAGE, { recursive: true });
  await build({
    entryPoints: [join(ROOT, "src/stage.ts")],
    bundle: true,
    format: "iife",
    platform: "browser",
    target: "chrome130",
    outfile: join(STAGE, "stage.js"),
    loader: { ".webp": "dataurl" },
    logLevel: "warning",
  });
  await writeFile(
    join(STAGE, "index.html"),
    `<!doctype html><meta charset="utf-8"><style>${FONTS}
:root { --sf: "Inter", system-ui, sans-serif; --sfr: "Inter", system-ui, sans-serif; --ny: "Source Serif", serif; --display: "Instrument Serif", serif; --mono: "Plex Mono", monospace; }
* { box-sizing: border-box; }
html, body { margin: 0; background: #000; }
body { -webkit-font-smoothing: antialiased; text-rendering: geometricPrecision; font-synthesis: none; }
#root { position: relative; overflow: hidden; }
</style><div id="root"></div><script src="stage.js"></script>`,
  );
}

async function main() {
  await stage();
  const browser = await chromium.launch();
  const contexts = new Map<
    number,
    Awaited<ReturnType<typeof browser.newContext>>
  >();
  const pageFor = async (scale: number) => {
    let context = contexts.get(scale);
    if (!context) {
      context = await browser.newContext({ deviceScaleFactor: scale });
      contexts.set(scale, context);
    }
    const page = context.pages()[0] ?? (await context.newPage());
    if (page.url() === "about:blank")
      await page.goto(pathToFileURL(join(STAGE, "index.html")).href);
    return page;
  };

  const probe = await pageFor(1);
  const frames: {
    file: string;
    width: number;
    height: number;
    scale: number;
    duration?: number;
  }[] = await probe.evaluate(() => window.frames_);
  const chosen = frames.filter(
    (f) => filters.length === 0 || filters.some((x) => f.file.includes(x)),
  );

  for (const frame of chosen) {
    if (frame.duration) {
      if (withVideo || onlyVideo)
        await renderVideo(await pageFor(frame.scale), frame);
      continue;
    }
    if (onlyVideo) continue;
    const page = await pageFor(frame.scale);
    await page.setViewportSize({ width: frame.width, height: frame.height });
    await page.evaluate((file) => window.draw(file, 0), frame.file);
    const shot = await page.locator("#root").screenshot({ type: "png" });
    const target = join(ROOT, `${frame.file}.png`);
    await mkdir(dirname(target), { recursive: true });
    await sharp(shot).removeAlpha().png({ compressionLevel: 9 }).toFile(target);
    // A small copy for looking through, beside the gallery's.
    const preview = join(OUT, "preview", `${frame.file}.webp`);
    await mkdir(dirname(preview), { recursive: true });
    await sharp(shot)
      .resize({ width: Math.min(900, frame.width * frame.scale) })
      .webp({ quality: 86 })
      .toFile(preview);
    console.log(
      `  ${frame.file}.png  ${frame.width * frame.scale}×${frame.height * frame.scale}`,
    );
  }
  await browser.close();
}

/** A moving frame, drawn at 30 frames a second and piped to ffmpeg as PNGs,
    with its soundtrack, to App Preview's H.264 and AAC. */
async function renderVideo(
  page: Awaited<
    ReturnType<Awaited<ReturnType<typeof chromium.launch>>["newPage"]>
  >,
  frame: {
    file: string;
    width: number;
    height: number;
    scale: number;
    duration?: number;
  },
) {
  const fps = 30;
  const count = Math.round(frame.duration! * fps);
  const target = join(ROOT, `${frame.file}.mp4`);
  await mkdir(dirname(target), { recursive: true });
  const audio = join(STAGE, "soundtrack.wav");
  await soundtrack(audio, frame.duration!);
  await page.setViewportSize({ width: frame.width, height: frame.height });
  const ffmpeg = spawn(
    "ffmpeg",
    [
      "-y",
      "-loglevel",
      "error",
      "-f",
      "image2pipe",
      "-framerate",
      String(fps),
      "-c:v",
      "png",
      "-i",
      "-",
      "-i",
      audio,
      "-map",
      "0:v",
      "-map",
      "1:a",
      "-c:v",
      "libx264",
      "-profile:v",
      "high",
      "-level:v",
      "4.0",
      "-pix_fmt",
      "yuv420p",
      // A constant 11 Mbps, inside the 10–12 Apple asks for: left to
      // itself x264 spends far less on a film this calm.
      "-b:v",
      "11M",
      "-minrate",
      "11M",
      "-maxrate",
      "11M",
      "-bufsize",
      "11M",
      "-x264-params",
      "nal-hrd=cbr",
      "-r",
      String(fps),
      "-vf",
      `scale=${frame.width * frame.scale}:${frame.height * frame.scale}:flags=lanczos,setsar=1`,
      "-c:a",
      "aac",
      "-b:a",
      "256k",
      "-ar",
      "48000",
      "-ac",
      "2",
      "-movflags",
      "+faststart",
      "-shortest",
      target,
    ],
    { stdio: ["pipe", "inherit", "inherit"] },
  );
  const done = new Promise<void>((resolve, reject) =>
    ffmpeg.on("close", (code) =>
      code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}`)),
    ),
  );
  for (let i = 0; i < count; i++) {
    await page.evaluate(
      ([file, t]) => window.draw(file as string, t as number),
      [frame.file, i / fps],
    );
    const shot = await page.locator("#root").screenshot({ type: "png" });
    if (!ffmpeg.stdin.write(shot))
      await new Promise((r) => ffmpeg.stdin.once("drain", r));
    if (i % 90 === 0) console.log(`  ${frame.file}.mp4  frame ${i}/${count}`);
  }
  ffmpeg.stdin.end();
  await done;
  await rm(audio);
  console.log(
    `  ${frame.file}.mp4  ${frame.width * frame.scale}×${frame.height * frame.scale}, ${frame.duration}s`,
  );
}

/** The preview's sound: a slow, quiet chord that brightens toward the
    middle of the day and settles at night, so the film has a stereo track
    as Apple asks, and one worth leaving on. */
async function soundtrack(file: string, duration: number) {
  const { writeSoundtrack } = await import("./soundtrack.ts");
  await writeSoundtrack(file, duration);
}

await main();
