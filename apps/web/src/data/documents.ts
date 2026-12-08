/**
 * The documents floating on their page (pages/unlisted/documents.astro):
 * each a title, then its links and pictures in reading order. To add, remove
 * or reorder one, change the list here; the page arranges however many there
 * are (lib/floating-layout.ts). The sample documents below are placeholders.
 */
import { APPS_PATH, INFO_PATH, NOW_PATH, PLAN_PATH } from "@/lib/routes";
import androidDay from "@/assets/documents/android-01-day-sunrise.webp";
import androidWeek from "@/assets/documents/android-02-week.webp";

/** A link. One with a scheme (`https://`) opens in a new tab; a path stays
    on the site. */
export interface DocumentLink {
  kind: "link";
  href: string;
  label: string;
}

/** A picture: imported from `src/assets` (which gives its size), or a full
    URL with its size given, so the sheet holds its space while it loads. */
export interface DocumentPicture {
  kind: "picture";
  image: { src: string; width: number; height: number };
  alt: string;
}

export type DocumentEntry = DocumentLink | DocumentPicture;

export interface FloatingDocument {
  /** Unique among the documents: what keeps a sheet itself as it opens and
      closes. */
  id: string;
  title: string;
  entries: DocumentEntry[];
}

/** The page's title, on the plate the documents float around. */
export const DOCUMENTS_TITLE = "Documents";

export const DOCUMENTS: FloatingDocument[] = [
  {
    id: "around-the-site",
    title: "Around the site",
    entries: [
      { kind: "link", href: NOW_PATH, label: "Horizon Time now" },
      { kind: "link", href: PLAN_PATH, label: "Plan a moment" },
      { kind: "link", href: INFO_PATH, label: "What Horizon Time is" },
      { kind: "link", href: APPS_PATH, label: "The apps" },
    ],
  },
  {
    id: "android",
    title: "Horizon Time & Calendar for Android",
    entries: [
      {
        kind: "picture",
        image: androidDay,
        alt: "A day in the calendar, shaded from sunrise",
      },
      { kind: "link", href: APPS_PATH, label: "Get the app" },
      {
        kind: "picture",
        image: androidWeek,
        alt: "A week in the calendar, each day shaded by its daylight",
      },
    ],
  },
  {
    id: "elsewhere",
    title: "Elsewhere",
    entries: [
      {
        kind: "link",
        href: "https://www.geonames.org",
        label: "GeoNames, where the planner's cities come from",
      },
      {
        kind: "link",
        href: "https://github.com/mourner/suncalc",
        label: "SunCalc, which places the sun",
      },
    ],
  },
];
