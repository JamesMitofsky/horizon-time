/**
 * A photo's composite as a layered Photoshop file, so the last of a fit
 * can be done in Photoshop: the same work as photo.ts's `intoPhoto`, kept
 * as layers and settings rather than flattened.
 *
 * Bottom to top:
 *
 * - Photo, the photograph as it is, and over it, where the photo's own
 *   screen glowed into the dark, that glow taken out.
 * - Screen, a group whose layer mask is the matte: the display's ellipse
 *   less what's in front of it. Inside it, in the order photo.ts works:
 *   - each moment's face as a smart object, its contents the face drawn
 *     unclipped at twice the screen's size, its four corners where the
 *     face's square lands on the photo, so Photoshop's own Free Transform
 *     (and its Perspective and Warp) moves it, and a Gaussian Blur smart
 *     filter for the photo's focus. One is shown; the rest are hidden,
 *     to show instead, and Replace Contents swaps in any other face;
 *   - Saturation (Hue/Saturation) and Contrast (Levels' midtone), then the
 *     screen's black and white points (Levels on each channel, output);
 *   - Edge fade, the screen's black at its rim, in Normal;
 *   - Glare, the scene's light in the glass and the sheen, in Screen;
 *   - Grain, the photo's own, in Linear Light at 50%, which adds it.
 * - Glow, the screen's light spilling past the glass, in Screen.
 *
 * Photoshop draws the layers itself; the file's composite, which other
 * apps preview, is intoPhoto's.
 */
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { writePsdBuffer, type Layer, type Psd } from "ag-psd";
import { SCREEN, type Face } from "./face.ts";
import {
  gradeRgb,
  glassAt,
  grainField,
  intoPhoto,
  matteIn,
  photoNoise,
  placementOf,
  warpFace,
  workBox,
  type Box,
  type Grade,
  type Screen,
} from "./photo.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const sharp = createRequire(here("../../web/package.json"))("sharp");

/** RGBA pixels for ag-psd. */
const pixels = (width: number, height: number, data: Uint8ClampedArray) => ({
  width,
  height,
  data,
});

/** RGB, or RGB and an alpha, as RGBA. */
function rgba(
  rgb: Buffer,
  w: number,
  h: number,
  alpha?: (i: number) => number,
) {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    out[i * 4] = rgb[i * 3];
    out[i * 4 + 1] = rgb[i * 3 + 1];
    out[i * 4 + 2] = rgb[i * 3 + 2];
    out[i * 4 + 3] = alpha ? Math.round(alpha(i) * 255) : 255;
  }
  return out;
}

/** A grey mask from 0–1 values. */
function maskData(values: Float32Array, w: number, h: number) {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const v = Math.round(Math.min(1, Math.max(0, values[i])) * 255);
    out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = v;
    out[i * 4 + 3] = 255;
  }
  return out;
}

const bounds = (box: Box) => ({
  left: box.x0,
  top: box.y0,
  right: box.x0 + box.w,
  bottom: box.y0 + box.h,
});

/** A Levels channel that passes everything through. */
const level = (over: Partial<Record<string, number>> = {}) => ({
  shadowInput: 0,
  highlightInput: 255,
  shadowOutput: 0,
  highlightOutput: 255,
  midtoneInput: 1,
  ...over,
});

/** Hue/Saturation's colour ranges, as Photoshop sets them. */
const hueRange = (a: number, b: number, c: number, d: number) => ({
  a,
  b,
  c,
  d,
  hue: 0,
  saturation: 0,
  lightness: 0,
});

export interface PsdFace {
  /** The moment, as the layer is named for it. */
  name: string;
  face: Face;
}

/**
 * The layered file for `photo` (a file path), its screen and grade, with
 * `faces` as smart objects, `shown` the one visible.
 */
export async function photoPsd(
  photo: string,
  screen: Screen,
  grade: Grade,
  faces: PsdFace[],
  shown: string,
): Promise<Buffer> {
  const base = await sharp(photo)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = base.info;
  const box = workBox(screen, grade, width, height);
  const { x0, y0, w, h } = box;
  const matte = await matteIn(screen, box);
  const { toFace, corners } = placementOf(screen);

  // Where the face's square lands, which its smart objects' pixels cover.
  const xs = corners.map(([x]) => x);
  const ys = corners.map(([, y]) => y);
  const faceBox: Box = {
    x0: Math.max(0, Math.floor(Math.min(...xs))),
    y0: Math.max(0, Math.floor(Math.min(...ys))),
    w: 0,
    h: 0,
  };
  faceBox.w = Math.min(width, Math.ceil(Math.max(...xs))) - faceBox.x0;
  faceBox.h = Math.min(height, Math.ceil(Math.max(...ys))) - faceBox.y0;

  const linkedFiles: Psd["linkedFiles"] = [];
  const faceLayers: Layer[] = [];
  for (const { name, face } of faces) {
    const id = randomUUID();
    const contents: Buffer = await sharp(
      Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${SCREEN * 2}" height="${SCREEN * 2}" viewBox="0 0 ${SCREEN} ${SCREEN}">${face.svg}</svg>`,
      ),
    )
      .flatten({ background: "#000" })
      .png()
      .toBuffer();
    linkedFiles.push({
      id,
      name: `face-${name}.png`,
      type: "png ",
      creator: "8BIM",
      data: new Uint8Array(contents),
    });
    const warped = await warpFace(face, screen, faceBox);
    const blurred: Buffer =
      (grade.softness ?? 0) >= 0.3
        ? await sharp(warped, {
            raw: { width: faceBox.w, height: faceBox.h, channels: 3 },
          })
            .blur(grade.softness)
            .raw()
            .toBuffer()
        : warped;
    faceLayers.push({
      name: `Face · ${name}`,
      hidden: name !== shown,
      ...bounds(faceBox),
      imageData: pixels(
        faceBox.w,
        faceBox.h,
        rgba(blurred, faceBox.w, faceBox.h),
      ),
      placedLayer: {
        id,
        placed: id,
        type: "raster",
        transform: corners.flat(),
        width: SCREEN * 2,
        height: SCREEN * 2,
        // The photo's focus, and, off to start with, a camera's
        // sharpening, which leaves a light halo along dark edges.
        filter: {
          enabled: true,
          validAtPosition: false,
          maskEnabled: false,
          maskLinked: false,
          maskExtendWithWhite: true,
          list: [
            {
              name: "Gaussian Blur",
              opacity: 1,
              blendMode: "normal",
              enabled: (grade.softness ?? 0) > 0,
              hasOptions: true,
              foregroundColor: { r: 0, g: 0, b: 0 },
              backgroundColor: { r: 255, g: 255, b: 255 },
              type: "gaussian blur",
              filter: {
                radius: {
                  units: "Pixels",
                  value: Math.max(0.1, grade.softness ?? 0),
                },
              },
            },
            {
              name: "Unsharp Mask",
              opacity: 1,
              blendMode: "normal",
              enabled: false,
              hasOptions: true,
              foregroundColor: { r: 0, g: 0, b: 0 },
              backgroundColor: { r: 255, g: 255, b: 255 },
              type: "unsharp mask",
              filter: {
                amount: 60,
                radius: { units: "Pixels", value: 1 },
                threshold: 0,
              },
            },
          ],
        },
      },
    });
  }

  // The light on the glass and the edge fade, from the face's own plane.
  const glare = new Uint8ClampedArray(w * h * 4);
  const fade = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const [fx, fy] = [
        toFace[0] * (x0 + x + 0.5) + toFace[1] * (y0 + y + 0.5) + toFace[2],
        toFace[3] * (x0 + x + 0.5) + toFace[4] * (y0 + y + 0.5) + toFace[5],
      ].map(
        (v) =>
          v /
          (toFace[6] * (x0 + x + 0.5) + toFace[7] * (y0 + y + 0.5) + toFace[8]),
      );
      const { shine, reflect, lift } = glassAt(grade, fx, fy);
      for (let c = 0; c < 3; c++) {
        const k = Math.min(1, reflect) * ((grade.glare?.color[c] ?? 0) / 255);
        // Screen of the sheen and the glare, as photo.ts lays them on.
        glare[i * 4 + c] = 255 - ((255 - shine) * (255 - k * 255)) / 255;
        fade[i * 4 + c] = grade.black[c];
      }
      glare[i * 4 + 3] = 255;
      fade[i * 4 + 3] = Math.round((1 - lift) * 255);
    }
  }

  // The grain: the photo's, measured round the screen, about mid-grey for
  // Linear Light at 50%, which adds a layer's difference from mid-grey.
  const sigma = await photoNoise(base.data, width, height, screen.ellipse);
  const noise = await grainField(w, h, grade.grainSize ?? 0.55);
  const grain = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    for (let c = 0; c < 3; c++) {
      grain[i * 4 + c] = Math.round(
        127.5 + noise[c][i] * sigma[c] * (grade.grain ?? 1),
      );
    }
    grain[i * 4 + 3] = 255;
  }

  const screenGroup: Layer = {
    name: "Screen",
    opened: true,
    blendMode: "normal",
    ...bounds(box),
    mask: {
      ...bounds(box),
      defaultColor: 0,
      imageData: pixels(w, h, maskData(matte, w, h)),
    },
    children: [
      ...faceLayers,
      {
        name: "Saturation",
        adjustment: {
          type: "hue/saturation",
          master: {
            ...hueRange(0, 0, 0, 0),
            saturation: Math.round(
              Math.max(
                -100,
                Math.min(100, ((grade.saturation ?? 1) - 1) * 100),
              ),
            ),
          },
          reds: hueRange(315, 345, 15, 45),
          yellows: hueRange(15, 45, 75, 105),
          greens: hueRange(75, 105, 135, 165),
          cyans: hueRange(135, 165, 195, 225),
          blues: hueRange(195, 225, 255, 285),
          magentas: hueRange(255, 285, 315, 345),
        },
      },
      {
        name: "Contrast",
        adjustment: {
          type: "levels",
          rgb: level({ midtoneInput: 1 / (grade.gamma ?? 1) }),
          red: level(),
          green: level(),
          blue: level(),
        },
      },
      {
        name: "Black and white points",
        adjustment: {
          type: "levels",
          rgb: level(),
          red: level({
            shadowOutput: grade.black[0],
            highlightOutput: grade.white[0],
          }),
          green: level({
            shadowOutput: grade.black[1],
            highlightOutput: grade.white[1],
          }),
          blue: level({
            shadowOutput: grade.black[2],
            highlightOutput: grade.white[2],
          }),
        },
      },
      {
        name: "Edge fade",
        ...bounds(box),
        imageData: pixels(w, h, fade),
      },
      {
        name: "Glare",
        blendMode: "screen",
        ...bounds(box),
        imageData: pixels(w, h, glare),
      },
      {
        name: "Grain",
        blendMode: "linear light",
        opacity: 0.5,
        ...bounds(box),
        imageData: pixels(w, h, grain),
      },
    ],
  };

  const layers: Layer[] = [
    {
      name: "Photo",
      left: 0,
      top: 0,
      right: width,
      bottom: height,
      imageData: pixels(width, height, rgba(base.data, width, height)),
    },
  ];

  // The photo's own screen's glow, taken out of the dark round it.
  if (grade.unglow && grade.unglowRadius) {
    const old = Buffer.alloc(w * h * 3);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const p = ((y0 + y) * width + x0 + x) * 3;
        for (let c = 0; c < 3; c++) {
          old[i * 3 + c] = Math.round(base.data[p + c] * matte[i]);
        }
      }
    }
    const bloom: Buffer = await sharp(old, {
      raw: { width: w, height: h, channels: 3 },
    })
      .blur(grade.unglowRadius)
      .raw()
      .toBuffer();
    const cleaned = Buffer.alloc(w * h * 3);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const p = ((y0 + y) * width + x0 + x) * 3;
        for (let c = 0; c < 3; c++) {
          const v = base.data[p + c] - bloom[i * 3 + c] * grade.unglow;
          cleaned[i * 3 + c] = Math.max(
            Math.min(base.data[p + c], grade.black[c]),
            Math.round(v),
          );
        }
      }
    }
    layers.push({
      name: "Old screen's glow, taken out",
      ...bounds(box),
      imageData: pixels(w, h, rgba(cleaned, w, h)),
    });
  }

  layers.push(screenGroup);

  // The screen's own glow, past the glass.
  if (grade.glow && grade.glowRadius) {
    const shownFace = faces.find((f) => f.name === shown)!.face;
    const lit = gradeRgb(await warpFace(shownFace, screen, box), grade);
    for (let i = 0; i < w * h; i++) {
      for (let c = 0; c < 3; c++)
        lit[i * 3 + c] = Math.round(lit[i * 3 + c] * matte[i]);
    }
    const glow: Buffer = await sharp(lit, {
      raw: { width: w, height: h, channels: 3 },
    })
      .blur(grade.glowRadius)
      .raw()
      .toBuffer();
    for (let i = 0; i < glow.length; i++)
      glow[i] = Math.round(glow[i] * grade.glow);
    layers.push({
      name: "Glow",
      blendMode: "screen",
      ...bounds(box),
      imageData: pixels(w, h, rgba(glow, w, h)),
    });
  }

  // The composite other apps preview: intoPhoto's, with the shown face.
  const composite: Buffer = await (
    await intoPhoto(
      photo,
      screen,
      faces.find((f) => f.name === shown)!.face,
      grade,
    )
  )
    .ensureAlpha()
    .raw()
    .toBuffer();

  const psd: Psd = {
    width,
    height,
    imageData: pixels(width, height, new Uint8ClampedArray(composite)),
    children: layers,
    linkedFiles,
  };
  return writePsdBuffer(psd, { generateThumbnail: false });
}
