/**
 * The documents floating on their page (pages/unlisted/documents.astro):
 * each a title, then its links and pictures in reading order. To add, remove
 * or reorder one, change the list here; the page arranges however many there
 * are (lib/floating-layout.ts), and the search finds them by their words
 * (lib/document-search.ts). "Around the site", "Horizon Time & Calendar for
 * Android" and "Elsewhere" are samples, to be replaced.
 */
import {
  APPS_PATH,
  HOME_BASE_PATH,
  INFO_PATH,
  NOW_PATH,
  PLAN_PATH,
  RETREAT_PATH,
} from "@/lib/routes";
import androidDay from "@/assets/documents/android-01-day-sunrise.webp";
import androidWeek from "@/assets/documents/android-02-week.webp";

/** A link: a full URL, or a path on this site. Every link opens in a new
    tab, so the sheets stay where the reader left them. */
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
  /** Unique among the documents: what keeps a sheet itself, gliding to a new
      place rather than leaving and arriving, as a search narrows the rest. */
  id: string;
  title: string;
  entries: DocumentEntry[];
}

/** The page's title, in its tab. */
export const DOCUMENTS_TITLE = "Documents";

/** What the search the documents float around asks for. */
export const DOCUMENTS_SEARCH_PLACEHOLDER = "Search documents";

export const DOCUMENTS: FloatingDocument[] = [
  {
    id: "unlisted-pages",
    title: "Unlisted pages",
    entries: [
      /* By path rather than by the production address, so each preview
         deployment links its own copy, and straight to where the page lives
         now rather than through its old address's redirect. */
      { kind: "link", href: RETREAT_PATH, label: "Retreat weekend" },
      { kind: "link", href: HOME_BASE_PATH, label: "Home-base Horizon Time" },
    ],
  },
  {
    id: "paragonday",
    title: "Paragonday",
    entries: [
      {
        kind: "link",
        href: "https://www.figma.com/design/4iOsKKHEjtgyhPgRZPKGIj/Paragonday?node-id=3271-5494&p=f&t=mh7XRfVOGMeUU6hJ-0",
        label: "Paragonday Figma",
      },
    ],
  },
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
