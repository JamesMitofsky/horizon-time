/**
 * The documents floating on their page (pages/unlisted/documents.astro):
 * each a title, then its links and pictures in reading order. To add, remove
 * or reorder one, change the list here; the page arranges however many there
 * are (lib/floating-layout.ts), and the search finds them by their words
 * (lib/document-search.ts).
 */
import { HOME_BASE_PATH, RETREAT_PATH } from "@/lib/routes";

/** A link: a full URL, or a path on this site. Every link opens in a new
    tab, so the sheets stay where the reader left them. */
export interface DocumentLink {
  kind: "link";
  href: string;
  label: string;
}

/** A picture: a WebP imported from `src/assets` (which gives its size), or
    a full URL with its size given, so the sheet holds its space while it
    loads. None of the documents has one yet. */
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
  /* The site's own unlisted pages are linked by path rather than by the
     production address, so each preview deployment links its own copy, and
     straight to where the page lives now rather than through its old
     address's redirect. */
  {
    id: "retreat",
    title: "Retreat",
    entries: [{ kind: "link", href: RETREAT_PATH, label: "Retreat weekend" }],
  },
  {
    id: "home-base",
    title: "Home base",
    entries: [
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
    id: "airbnb",
    title: "Airbnb",
    entries: [
      {
        kind: "link",
        href: "https://www.airbnb.com/trips/v1/1820660341325203373/ro/RESERVATION2_CHECKIN/HMMFKBXNA9?confirmationCode=HMMFKBXNA9&reservationType=STAY&joinSuccess=true",
        label: "Retreat weekend reservation",
      },
    ],
  },
];
