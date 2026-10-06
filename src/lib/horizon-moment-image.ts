/**
 * The link-preview images, each a card with the Horizon reading large and its
 * wall-clock time under it — nothing else, so a chat preview reads as the time
 * at a glance. A shared moment's card adds the day it falls on in the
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
  STARS,
  cloudStart,
  glowGradient,
  glowPercents,
  skyAt,
  type CloudImage,
  type SkyScheme,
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

/** Each cloud's image at the size the card draws it, and the paper tile —
    the same for every moment, so encoded once per instance and kept. */
let skyImages:
  | Promise<{ clouds: { src: string; height: number }[]; paper: string }>
  | undefined;
const loadSkyImages = () =>
  (skyImages ??= (async () => {
    const clouds = await Promise.all(
      CLOUDS.map(async (cloud) => {
        const width = cloudWidth(cloud.width);
        const src = await asPng(CLOUD_IMAGES[cloud.image], width);
        const { height = 0 } = await sharp(fromDataUrl(src)).metadata();
        return { src, height };
      }),
    );
    return { clouds, paper: await asPng(paperNoise) };
  })());

/** A width given as a percentage of the card's, in the card's pixels. */
const cloudWidth = (percent: number) =>
  Math.round((percent / 100) * MOMENT_IMAGE_SIZE.width);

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
  const { horizon, localTime } = momentReadings(moment);
  /* Its text's scheme read from the sky behind the reading, which sits left
     of the card's middle, rather than from the page's middle. */
  const sky = skyAt(moment.at, moment, CARD_TEXT_FOCUS);
  const text = TEXT[sky.scheme];
  const images = await loadSkyImages();

  /* Drawn first, so the clouds and readings paint over them; absolutely
     placed, so the column's layout never sees them. Each at the top of its
     twinkle, and scaled up from CSS pixels as the card is larger than a
     phone's screen; none at all by day. */
  const stars: CardNode[] =
    sky.stars === 0
      ? []
      : STARS.map((star) => {
          const size = star.size * 2;
          return div(
            {
              position: "absolute",
              left: Math.round((star.left / 100) * MOMENT_IMAGE_SIZE.width),
              top: Math.round((star.top / 100) * MOMENT_IMAGE_SIZE.height),
              width: size,
              height: size,
              borderRadius: size,
              backgroundColor: "#fffaf0",
              boxShadow: `0 0 ${size * 2}px #fffaf099`,
              opacity: star.brightness * sky.stars,
            },
            "",
          );
        });

  /* Drawn after the stars, so the readings paint over them; absolutely
     placed, so the column's layout never sees them. */
  const clouds: CardNode[] = CLOUDS.map((cloud, i) => ({
    type: "img",
    props: {
      src: images.clouds[i].src,
      width: cloudWidth(cloud.width),
      height: images.clouds[i].height,
      style: {
        position: "absolute",
        left: Math.round((cloudStart(cloud) / 100) * MOMENT_IMAGE_SIZE.width),
        top: Math.round((cloud.top / 100) * MOMENT_IMAGE_SIZE.height),
        opacity: cloud.opacity * sky.clouds,
      },
    },
  }));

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
