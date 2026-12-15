// Which phones send a shorter picture than their camera gives, and which
// part of the picture they send. No I/O: media.ts does the drawing.

/** The screen shape from which a phone's camera is cropped, long side over
 * short: 19.5:9, the iPhone 17's (2622 × 1206 pixels, 402 × 874 points),
 * and every iPhone's since the X. 20:9 and narrower Android phones are
 * narrower still and cropped too; a 16:9 phone (iPhone SE) and every iPad
 * are wider and aren't. A hundredth's give, because a screen's points
 * aren't its pixels to the last digit (the iPhone 16 is 393 × 852,
 * 2.168, and the 17 is 2.174). */
export const NARROW_SCREEN = 19.5 / 9;
const GIVE = 0.01;

/** Whether a screen, given in either orientation, is at least as narrow as
 * `NARROW_SCREEN`. */
export function isNarrowScreen(width: number, height: number): boolean {
  const short = Math.min(width, height);
  return short > 0 && Math.max(width, height) / short >= NARROW_SCREEN - GIVE;
}

/** The tallest picture sent, height over width: a phone's portrait 9:16
 * frame with a third of its height gone (16/9 × 2/3, a little under 5:6).
 * Fixed as a shape rather than as "a third", so a camera that gives a
 * shorter frame (3:4 on some Android phones) loses only what takes it to
 * this shape, rather than a third of a picture that wasn't too tall. */
export const TALLEST = (16 / 9) * (2 / 3);

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The part of a camera frame to send: the whole of a landscape or square
 * frame, and of a portrait one its bottom, to `TALLEST`, dropping the top.
 * The height is rounded down to even, which every encoder's 4:2:0 chroma needs. */
export function portraitCrop(width: number, height: number): Rect {
  const keep = Math.min(height, 2 * Math.floor((width * TALLEST) / 2));
  return { x: 0, y: height - keep, width, height: keep };
}
