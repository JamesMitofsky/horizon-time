/**
 * The documents floating on their page (pages/unlisted/documents.astro):
 * each a picture with its title under it, the whole sheet one link. To add,
 * remove or reorder one, change the list here; the page arranges however
 * many there are (lib/floating-layout.ts), and the search finds them by
 * their words (lib/document-search.ts).
 */
import { HOME_BASE_PATH, RETREAT_PATH } from "@/lib/routes";
import retreatImage from "@/assets/documents/retreat.webp";
import homeBaseImage from "@/assets/documents/home-base.webp";
import paragondayImage from "@/assets/documents/paragonday.webp";
import airbnbImage from "@/assets/documents/airbnb.webp";

/** An image: a WebP imported from `src/assets` (which gives its size), or
    a full URL with its size given, so the sheet holds its space while it
    loads. */
export interface DocumentImage {
  src: string;
  width: number;
  height: number;
}

export interface FloatingDocument {
  /** Unique among the documents: what keeps a sheet itself, gliding to a new
      place rather than leaving and arriving, as a search narrows the rest. */
  id: string;
  /** The sheet's one line of words, set small under its picture. */
  title: string;
  /** Where the sheet leads: a full URL, or a path on this site. The whole
      sheet is the link, and it opens in a new tab, so the sheets stay where
      the reader left them. */
  href: string;
  /** Every document has one, and it is most of the sheet: what the eye
      finds a sheet by. Cropped to the room the sheet leaves it, from its
      top, so a screenshot of a page keeps the page's head. The page's build
      fails on a document without one (pages/unlisted/documents.astro). */
  picture: { image: DocumentImage; alt: string };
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
    title: "Retreat weekend",
    href: RETREAT_PATH,
    picture: {
      image: retreatImage,
      alt: "The retreat weekend's agenda, Friday night into Saturday down a day's sky",
    },
  },
  {
    id: "home-base",
    title: "Home-base Horizon Time",
    href: HOME_BASE_PATH,
    picture: {
      image: homeBaseImage,
      alt: "Home base: everyone's Horizon Time, a card each",
    },
  },
  {
    id: "paragonday",
    title: "Paragonday Figma",
    href: "https://www.figma.com/design/4iOsKKHEjtgyhPgRZPKGIj/Paragonday?node-id=3271-5494&p=f&t=mh7XRfVOGMeUU6hJ-0",
    picture: {
      image: paragondayImage,
      alt: "The Paragonday Figma canvas: Horizon Time screens and Paragonday Systems wordmarks",
    },
  },
  {
    id: "airbnb",
    title: "Airbnb reservation",
    href: "https://www.airbnb.com/trips/v1/1820660341325203373/ro/RESERVATION2_CHECKIN/HMMFKBXNA9?confirmationCode=HMMFKBXNA9&reservationType=STAY&joinSuccess=true",
    picture: {
      image: airbnbImage,
      alt: "The Airbnb's living room: a gray sectional on a blue hexagon rug",
    },
  },
];
