/**
 * The link-preview image for a shared Horizon Time moment: the Horizon reading
 * large, the sender's wall-clock time under it, and nothing else, so a chat
 * preview reads as the time at a glance.
 *
 * Server-only. Satori lays the card out and turns its text into paths, and
 * sharp rasterises that SVG — so no font has to exist where the function runs.
 * PNG rather than SVG because no messaging app will show an SVG preview.
 */
import satori from "satori";
import sharp from "sharp";
import {
  MOMENT_IMAGE_SIZE,
  momentReadings,
  type HorizonMoment,
} from "@/lib/horizon-moment";

/* Static WOFF cuts of the site's faces, because satori reads neither WOFF2 nor
   variable fonts. Inlined into the server bundle by Vite's `?inline` rather
   than read off disk at request time, which would depend on the function's
   file tracing having picked them up. Latin only: every glyph the card can
   show is a digit, a Horizon label, AM/PM or a zone abbreviation. */
import bitterSemibold from "@fontsource/bitter/files/bitter-latin-600-normal.woff?inline";
import mulishBold from "@fontsource/mulish/files/mulish-latin-700-normal.woff?inline";

const fromDataUrl = (dataUrl: string) =>
  Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");

const fonts = [
  { name: "Bitter", data: fromDataUrl(bitterSemibold), weight: 600 as const },
  { name: "Mulish", data: fromDataUrl(mulishBold), weight: 700 as const },
];

/* The site's light-scheme `--foreground`, and a dark grey for the wall-clock
   line: secondary to the Horizon reading, but read at a glance too, so well
   above the site's muted grey. A preview sits on whatever the chat app draws
   around it, so it carries its own background rather than following a
   colour scheme. */
const FOREGROUND = "hsl(0 0% 7%)";
const SECONDARY = "hsl(240 5% 26%)";
const BACKGROUND = "hsl(0 0% 100%)";

/** Satori takes React elements but only reads `type` and `props`, so plain
    objects in that shape do — no React needed on the server for one card. */
interface CardNode {
  type: "div";
  props: {
    style: Record<string, string | number>;
    children: CardNode[] | string;
  };
}

const div = (
  style: CardNode["props"]["style"],
  children: CardNode["props"]["children"],
): CardNode => ({ type: "div", props: { style, children } });

export async function renderMomentImage(moment: HorizonMoment) {
  const { horizon, sexagesimal } = momentReadings(moment);

  const card = div(
    {
      width: "100%",
      height: "100%",
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      justifyContent: "center",
      gap: 28,
      backgroundColor: BACKGROUND,
    },
    [
      div(
        {
          fontFamily: "Bitter",
          fontWeight: 600,
          fontSize: 168,
          lineHeight: 1,
          letterSpacing: "-0.02em",
          color: FOREGROUND,
        },
        horizon,
      ),
      div(
        {
          fontFamily: "Mulish",
          fontWeight: 700,
          fontSize: 88,
          lineHeight: 1,
          color: SECONDARY,
        },
        sexagesimal,
      ),
    ],
  );

  const svg = await satori(card as unknown as Parameters<typeof satori>[0], {
    ...MOMENT_IMAGE_SIZE,
    fonts,
  });
  return sharp(Buffer.from(svg)).png().toBuffer();
}
