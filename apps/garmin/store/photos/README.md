# Watch photos for the Store's images

Photographs of Garmin watches that `render.ts` sets the face into (see
`photo.ts`). They were supplied by James Mitofsky on 2 November 2026 as
screenshots, about 900 px wide, and are kept here as lossless WebP: the
same pixels as the PNGs supplied (RGB checked identical), their colour
profile kept.

**Licence: unconfirmed.** They look like stock photography (possibly
Unsplash), but their source and terms haven't been checked. Confirm both
before any image made from them is published, and credit them if the
licence asks. Four of the five show other Garmin models than the
Forerunner 965 the face is for.

| File          | Size     | What it shows                                                                                                           | Watch                       | Moment shown | Light                |
| ------------- | -------- | ----------------------------------------------------------------------------------------------------------------------- | --------------------------- | ------------ | -------------------- |
| `bog.webp`    | 874×658  | A wrist held out over a boardwalk through a misty bog, pink sky before sunrise; sweater cuff over the watch's left edge | epix (Gen 2) / Pro, black   | dawn         | pre-sunrise twilight |
| `beach.webp`  | 988×674  | A hand checking a watch at the beach, the watch turned well over on the wrist                                           | fenix 6, black              | afternoon    | overcast day         |
| `trail.webp`  | 954×632  | A wrist on a forest trail, orange sleeve and strap                                                                      | fenix 8, steel, orange band | morning      | soft daylight        |
| `city.webp`   | 832×626  | A thumb pressing a button, city lights out of focus behind                                                              | Forerunner, black           | dusk         | blue hour            |
| `tactix.webp` | 1030×690 | The watch standing alone on a blue mat, face on                                                                         | tactix (fenix 6 based)      | afternoon    | cool indoor daylight |

Each photo's fit (its screen's ellipse, turn, anything in front of the
glass, and its grade) is in `PHOTOS` in `render.ts`. The sizes above are
part of it: a photo of any other size is skipped, since its fit was
measured in these pixels. A replacement photo needs a new fit; the fitting
tool (`STORE_EDITOR=1`) or the ray-and-ellipse method in `photo.ts`'s
notes gives one.
