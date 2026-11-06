/**
 * The Apple Watch faces the site offers: Apple's own faces, set up with
 * Horizon Time's complications and exported from the Watch app, since Apple
 * lets no one else draw a face. The iOS app offers the same ones from the
 * same files (`apps/ios/HorizonCalendar/WatchFaces.swift`).
 *
 * `src/assets/watch-faces/watch-faces.json` lists them, in the order they're
 * shown. Each face's id names its preview beside it (`<id>.webp`) and its
 * face file in `public/watch-faces` (`<id>.watchface`).
 * `scripts/check-watch-faces.mjs` holds the list and the files to each other.
 */
import type { ImageMetadata } from "astro";
import { z } from "zod";
import manifest from "@/assets/watch-faces/watch-faces.json";
import { WATCH_FACES_PATH } from "@/lib/routes";

const WatchFaceEntry = z.object({
  /** The name the face's files share. */
  id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  /** Apple's name for the face, e.g. "Modular". */
  name: z.string().min(1),
  /** Which watches can add it, since some faces are on only some. */
  watches: z.string().min(1),
});

export interface WatchFace extends z.infer<typeof WatchFaceEntry> {
  /** The `.watchface` file, which Safari on an iPhone offers to add. */
  href: string;
  preview: ImageMetadata;
}

const previews = import.meta.glob<ImageMetadata>(
  "/src/assets/watch-faces/*.webp",
  { eager: true, import: "default" },
);

// Apple's own artwork, which Apple asks every face offered to be added with.
// It comes from Apple's design resources under Apple's licence, so it's added
// by hand, and with the first face: until then there's nothing to add.
const badges = import.meta.glob<ImageMetadata>(
  "/src/assets/add-apple-watch-face.svg",
  { eager: true, import: "default" },
);

const faces: WatchFace[] = z
  .array(WatchFaceEntry)
  .parse(manifest)
  .map((face) => {
    const preview = previews[`/src/assets/watch-faces/${face.id}.webp`];
    if (!preview) throw new Error(`Watch face "${face.id}" has no preview.`);
    return {
      ...face,
      href: `${WATCH_FACES_PATH}/${face.id}.watchface`,
      preview,
    };
  });

const badge = badges["/src/assets/add-apple-watch-face.svg"];

if (faces.length > 0 && !badge) {
  throw new Error(
    "Watch faces are listed but src/assets/add-apple-watch-face.svg, Apple's badge, is missing.",
  );
}

/** The faces to offer, with Apple's Add Apple Watch Face badge to offer each
    with, or nothing where none are listed yet. */
export const watchFaceOffer:
  { faces: WatchFace[]; badge: ImageMetadata } | undefined =
  faces.length > 0 && badge ? { faces, badge } : undefined;
