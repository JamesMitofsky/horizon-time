/**
 * The link-preview images, each a card with the Horizon reading large, its
 * flipside smaller beneath it, and its wall-clock time under both — nothing
 * else, so a chat preview reads as the time at a glance. A shared moment's card adds the day it falls on in the
 * bottom-right corner; the current reading's, which previews every page with
 * no moment of its own, has no day to name, since it is always today.
 *
 * Behind them is the moment's own sky (lib/sky.ts) — its glow from the sun
 * at that moment and place, its stars and its clouds where the page's sky has
 * them when it first appears — so the preview and the page it opens show the same sky.
 *
 * Server-only. Satori lays the card out and turns its text into paths, and
 * sharp rasterises that SVG — so no font has to exist where the function runs.
 * PNG rather than SVG because no messaging app will show an SVG preview.
 */
import satori from "satori";
import sharp from "sharp";
import { siteName } from "@/constants";
import {
  MOMENT_IMAGE_SIZE,
  momentDay,
  momentReadings,
  type HorizonMoment,
} from "@/lib/horizon-moment";
import {
  CLOUDS,
  SPARKLE_PATH,
  STARS,
  cloudStart,
  glowGradient,
  glowPercents,
  skyAt,
  starCount,
  type CloudImage,
  type SkyScheme,
  type Star,
} from "@/lib/sky";

/* Static WOFF cuts of the site's faces, because satori reads neither WOFF2 nor
   variable fonts. Inlined into the server bundle by Vite's `?inline` rather
   than read off disk at request time, which would depend on the function's
   file tracing having picked them up. Latin only: every glyph a card can
   show is a digit, a Horizon label, AM/PM, a day or month name, or the
   site's name. */
import bitterSemibold from "@fontsource/bitter/files/bitter-latin-600-normal.woff?inline";
import mulishBold from "@fontsource/mulish/files/mulish-latin-700-normal.woff?inline";

const fromDataUrl = (dataUrl: string) =>
  Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");

/* The sky's images, inlined for the same reason as the fonts. */
import cloud1 from "@/assets/sky/cloud-1.webp?inline";
import cloud3 from "@/assets/sky/cloud-3.webp?inline";
import paperNoise from "@/assets/sky/paper-noise.webp?inline";

const fonts = [
  { name: "Bitter", data: fromDataUrl(bitterSemibold), weight: 600 as const },
  { name: "Mulish", data: fromDataUrl(mulishBold), weight: 700 as const },
];

/* Each scheme's `--foreground` for the Horizon reading, and a grey for the
   wall-clock and day line: secondary to the reading, but read at a glance
   too, so well clear of the site's muted grey. A preview sits on whatever the
   chat app draws around it, so it never follows the viewer's colour scheme:
   it carries the moment's own sky, as the page does, and the text that sky's
   scheme carries. */
const TEXT: Record<SkyScheme, { foreground: string; secondary: string }> = {
  light: { foreground: "hsl(0 0% 7%)", secondary: "hsl(240 5% 26%)" },
  dark: { foreground: "hsl(0 0% 98%)", secondary: "hsl(240 5% 80%)" },
};

/** The card's margin at its left and right edges. */
const CARD_INSET = 96;

/** Where the card's readings sit, as fractions of its width and height: they
    run from its left margin, so most of their ink is in its left half. */
const CARD_TEXT_FOCUS = { x: 0.3, y: 0.5 };

/** Where the day sits, pinned in the bottom-right corner: where the glow
    rises at dawn and the far side of it at dusk, so its sky can call for
    the other scheme from the readings'. */
const CARD_DAY_FOCUS = { x: 0.8, y: 0.85 };

/** Satori takes React elements but only reads `type` and `props`, so plain
    objects in that shape do — no React needed on the server for one card. */
type CardStyle = Record<string, string | number>;
type CardNode =
  | { type: "div"; props: { style: CardStyle; children: CardNode[] | string } }
  | {
      type: "img";
      props: { src: string; width: number; height: number; style: CardStyle };
    };

const div = (style: CardStyle, children: CardNode[] | string): CardNode => ({
  type: "div",
  props: { style, children },
});

/** A WebP data URL as a PNG one, resized to `width` if given: satori reads no
    WebP. */
async function asPng(webp: string, width?: number) {
  const png = await sharp(fromDataUrl(webp))
    .resize(width ? { width } : undefined)
    .png()
    .toBuffer();
  return `data:image/png;base64,${png.toString("base64")}`;
}

const CLOUD_IMAGES: Record<CloudImage, string> = {
  "cloud-1": cloud1,
  "cloud-3": cloud3,
};

/** A cloud as the card draws it: its image at that size, and the alpha of
    each of its pixels, which says how much of a star behind it shows. */
interface CardCloud {
  src: string;
  left: number;
  top: number;
  width: number;
  height: number;
  alpha: Uint8Array;
}

/** Each cloud as the card draws it, and the paper tile — the same for every
    moment, so encoded once per instance and kept. */
let skyImages: Promise<{ clouds: CardCloud[]; paper: string }> | undefined;
const loadSkyImages = () =>
  (skyImages ??= (async () => {
    const clouds = await Promise.all(
      CLOUDS.map(async (cloud) => {
        const src = await asPng(
          CLOUD_IMAGES[cloud.image],
          cloudWidth(cloud.width),
        );
        const { data, info } = await sharp(fromDataUrl(src))
          .ensureAlpha()
          .extractChannel(3)
          .raw()
          .toBuffer({ resolveWithObject: true });
        return {
          src,
          left: Math.round((cloudStart(cloud) / 100) * MOMENT_IMAGE_SIZE.width),
          top: Math.round((cloud.top / 100) * MOMENT_IMAGE_SIZE.height),
          width: info.width,
          height: info.height,
          alpha: new Uint8Array(data),
        };
      }),
    );
    return { clouds, paper: await asPng(paperNoise) };
  })());

/** How much of the light at the card's pixel `x`, `y` the clouds let
    through, 0–1: none behind a cloud's body, some under its soft edge. The
    page's stars are covered by the clouds' shapes as they drift (Sky.svelte);
    the card's sky holds still, so each star is simply dimmed by what lies
    over it. */
function cloudClearance(clouds: readonly CardCloud[], x: number, y: number) {
  return clouds.reduce((clear, cloud) => {
    const column = Math.floor(x - cloud.left);
    const row = Math.floor(y - cloud.top);
    if (column < 0 || column >= cloud.width || row < 0 || row >= cloud.height)
      return clear;
    return clear * (1 - cloud.alpha[row * cloud.width + column] / 255);
  }, 1);
}

/** A width given as a percentage of the card's, in the card's pixels. */
const cloudWidth = (percent: number) =>
  Math.round((percent / 100) * MOMENT_IMAGE_SIZE.width);

/** Where the card's text sits, as fractions of its width and height, with
    room for the longest reading and a sparkle's rays: a star there would
    read as a stray mark on a glyph, where on the page, which is looked at
    for longer, it reads as a star behind the text. The readings span the
    card's width, as the longest of them nearly does. */
type CardArea = { left: number; right: number; top: number; bottom: number };
const CARD_READINGS_AREA: CardArea = {
  left: 0.05,
  right: 0.95,
  top: 0.17,
  bottom: 0.83,
};
const CARD_DAY_AREA: CardArea = {
  left: 0.6,
  right: 0.95,
  top: 0.77,
  bottom: 0.94,
};

const inArea = (star: Star, area: CardArea) =>
  star.left >= area.left * 100 &&
  star.left <= area.right * 100 &&
  star.top >= area.top * 100 &&
  star.top <= area.bottom * 100;

/** How much larger the card draws each star than the page does. The card
    holds as many stars to its pixel as the page to its CSS pixel, but a
    preview is shown well under its full size, where stars drawn at the
    page's size would all but vanish. */
const CARD_STAR_SCALE = 1.5;

/** A star on the card, at `light` of its full brightness: a
    dot as a point of light with a halo, a sparkle as its rays over a glow,
    as the page draws them. */
function cardStar(star: Star, light: number): CardNode {
  const size = star.size * CARD_STAR_SCALE;
  const style: CardStyle = {
    position: "absolute",
    left: (star.left / 100) * MOMENT_IMAGE_SIZE.width - size / 2,
    top: (star.top / 100) * MOMENT_IMAGE_SIZE.height - size / 2,
    width: size,
    height: size,
    opacity: star.brightness * light,
  };
  if (!star.sparkle) {
    return div(
      {
        ...style,
        borderRadius: size,
        backgroundColor: star.tint,
        boxShadow: `0 0 ${size}px ${star.tint}99`,
      },
      "",
    );
  }
  const rays = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 -1 2 2"><path d="${SPARKLE_PATH}" fill="${star.tint}"/></svg>`;
  return div(
    {
      ...style,
      display: "flex",
      backgroundImage: `radial-gradient(circle closest-side, ${star.tint}66, ${star.tint}00)`,
    },
    [
      {
        type: "img",
        props: {
          src: `data:image/svg+xml;base64,${Buffer.from(rays).toString("base64")}`,
          width: size,
          height: size,
          style: {},
        },
      },
    ],
  );
}

/** A card as a PNG. Satori lays it out as an SVG, and sharp rasterises it. */
async function toPng(card: CardNode) {
  const svg = await satori(card as unknown as Parameters<typeof satori>[0], {
    ...MOMENT_IMAGE_SIZE,
    fonts,
  });
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/** The card for a shared `moment`, its day named as it stands on `now`'s
    date. */
export const renderMomentImage = (moment: HorizonMoment, now: Date) =>
  renderReadingCard(moment, momentDay(moment, now));

/** The card for Horizon Time at `now` where `place` is, read in its zone, or
    with no place, the site's name alone over a plain ground: as on the now
    page, no stand-in place is read, since a reading under someone else's sky
    would pass for the viewer's own. */
export const renderNowImage = (
  now: Date,
  place: Omit<HorizonMoment, "at"> | null,
) =>
  place ? renderReadingCard({ ...place, at: now }, null) : renderNameCard();

/** A moment's readings over its sky, and its day in the corner if `day` is
    given. */
async function renderReadingCard(moment: HorizonMoment, day: string | null) {
  const { horizon, flipside, localTime } = momentReadings(moment);
  /* Its text's scheme read from the sky behind the reading, which sits left
     of the card's middle, rather than from the page's middle. */
  const sky = skyAt(moment.at, moment, CARD_TEXT_FOCUS);
  const text = TEXT[sky.scheme];
  const images = await loadSkyImages();

  /* Drawn first, so the clouds and readings paint over them; absolutely
     placed, so the column's layout never sees them. Each at the peak of its
     twinkle, dimmed by any cloud in front of it, and none at all by day. */
  const stars: CardNode[] =
    sky.stars === 0
      ? []
      : STARS.slice(
          0,
          starCount(MOMENT_IMAGE_SIZE.width, MOMENT_IMAGE_SIZE.height),
        )
          .filter(
            (star) =>
              !inArea(star, CARD_READINGS_AREA) &&
              (day === null || !inArea(star, CARD_DAY_AREA)),
          )
          .map((star) => ({
            star,
            light:
              sky.stars *
              cloudClearance(
                images.clouds,
                (star.left / 100) * MOMENT_IMAGE_SIZE.width,
                (star.top / 100) * MOMENT_IMAGE_SIZE.height,
              ),
          }))
          .filter(({ light }) => light > 0.01)
          .map(({ star, light }) => cardStar(star, light));

  /* Drawn after the stars, so the readings paint over them; absolutely
     placed, so the column's layout never sees them. */
  const clouds: CardNode[] = CLOUDS.map((cloud, i) => {
    const { src, left, top, width, height } = images.clouds[i];
    return {
      type: "img",
      props: {
        src,
        width,
        height,
        style: {
          position: "absolute",
          left,
          top,
          opacity: cloud.opacity * sky.clouds,
        },
      },
    };
  });

  /* Pinned to the corner rather than set in the column, so the readings
     stay centred as a pair, and the longest day (`Sep. 29, 2027`) can't
     crowd the wall-clock time. */
  const corner: CardNode[] =
    day === null
      ? []
      : [
          div(
            {
              position: "absolute",
              right: CARD_INSET,
              bottom: 64,
              fontFamily: "Mulish",
              fontWeight: 700,
              fontSize: 60,
              lineHeight: 1,
              whiteSpace: "nowrap",
              color:
                TEXT[skyAt(moment.at, moment, CARD_DAY_FOCUS).scheme].secondary,
            },
            day,
          ),
        ];

  const card = div(
    {
      width: "100%",
      height: "100%",
      display: "flex",
      flexDirection: "column",
      alignItems: "flex-start",
      justifyContent: "center",
      gap: 28,
      paddingLeft: CARD_INSET,
      paddingRight: CARD_INSET,
      backgroundColor: sky.color,
      backgroundImage: `url(${images.paper}), ${glowGradient(sky.glow, glowPercents(sky.glowCentre))}`,
      backgroundRepeat: "repeat, no-repeat",
    },
    [
      ...stars,
      ...clouds,
      /* The reading and its flipside as one block, closer to each other
         than to the wall-clock time, since they are two halves of one
         reading. The flipside in the reading's face, at the size the
         widget sets it against its own reading, in the secondary grey. */
      div(
        {
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-start",
          gap: 10,
        },
        [
          div(
            {
              fontFamily: "Bitter",
              fontWeight: 600,
              fontSize: 168,
              lineHeight: 1,
              letterSpacing: "-0.02em",
              color: text.foreground,
            },
            horizon,
          ),
          ...(flipside
            ? [
                div(
                  {
                    fontFamily: "Bitter",
                    fontWeight: 600,
                    fontSize: 72,
                    lineHeight: 1,
                    letterSpacing: "-0.01em",
                    color: text.secondary,
                  },
                  flipside,
                ),
              ]
            : []),
        ],
      ),
      div(
        {
          fontFamily: "Mulish",
          fontWeight: 700,
          fontSize: 112,
          lineHeight: 1,
          color: text.secondary,
        },
        localTime,
      ),
      ...corner,
    ],
  );

  return toPng(card);
}

/** The site's name over the page's own plain ground, with no sky: what the
    page itself shows until it has a place. */
async function renderNameCard() {
  const { paper } = await loadSkyImages();
  return toPng(
    div(
      {
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        paddingLeft: CARD_INSET,
        paddingRight: CARD_INSET,
        backgroundColor: "#ffffff",
        backgroundImage: `url(${paper})`,
        backgroundRepeat: "repeat",
        fontFamily: "Bitter",
        fontWeight: 600,
        /* Smaller than a reading, so the name holds one line. */
        fontSize: 144,
        lineHeight: 1,
        letterSpacing: "-0.02em",
        whiteSpace: "nowrap",
        color: TEXT.light.foreground,
      },
      siteName,
    ),
  );
}
