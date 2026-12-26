// The one shape every camera is sent in, and which part of a frame makes
// it. No I/O: media.ts does the drawing.

/** The camera's shape, long side over short, on every device: a phone's
 * upright 9:16 frame with its top third gone (16/9 × 2/3 = 32/27, a little
 * under 6:5). Upright pictures are sent 27:32 and sideways ones 32:27, so a
 * call's tiles are all one of two shapes, whatever camera is behind them. */
export const SHAPE = 32 / 27;

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Rounded down to even, which every encoder's 4:2:0 chroma needs. */
const even = (n: number) => 2 * Math.floor(n / 2);

/** The part of a camera frame to send, in `SHAPE`: upright if the frame is
 * taller than wide, sideways otherwise. A frame too long for it loses the
 * ends of its long side, and one too short loses the sides of its short
 * one. An upright frame's long side loses its top, which on a phone held
 * upright is the ceiling above the face; every other cut is taken evenly
 * from both ends, keeping the middle, where a laptop's camera has its
 * face. */
export function cameraCrop(width: number, height: number): Rect {
  const upright = height > width;
  const long = upright ? height : width;
  const short = upright ? width : height;
  const keepLong = even(Math.min(long, short * SHAPE));
  const keepShort = even(Math.min(short, long / SHAPE));
  const cutLong = long - keepLong;
  const cutShort = short - keepShort;
  return upright
    ? { x: even(cutShort / 2), y: cutLong, width: keepShort, height: keepLong }
    : {
        x: even(cutLong / 2),
        y: even(cutShort / 2),
        width: keepLong,
        height: keepShort,
      };
}
