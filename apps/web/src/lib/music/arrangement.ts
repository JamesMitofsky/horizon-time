/**
 * The site's arrangement of Kelp Procession: the piece as Hocket Walk shared
 * it, made slower and more spacious to sit behind the page. Applied to the
 * decoded piece rather than written into the share code, so the code stays
 * the tool's own and a new export of it takes the same arrangement.
 *
 * - The pulse is left out: a low thump on every beat, and the first part to
 *   come in, it was the heaviest thing in the song and the one that kept it
 *   grounded. The singers and the glass bell carry the tune without it.
 * - It plays at `SPEED` of its own pace. The player stretches the tempo
 *   only, never the pitch, and lengthens each note and echo with it.
 * - The echo repeats longer and louder, and every part sends more to it,
 *   and the reverb is at its fullest, so each note trails off into the
 *   room rather than stopping.
 */
import type { Piece } from "./hocket-player.js";

/** The tempo, as a share of the piece's own: 186 steps a minute becomes
    about 130, a step 0.46 s rather than 0.32 s. */
export const SPEED = 0.7;

/** The echo's feedback: how much of each repeat comes round again. The
    piece's own is 0.57; 0.68 lets a note ring through about twice as many
    repeats before it fades under the rest. */
const ECHO_FEEDBACK = 0.68;
/** The echo's level against the dry sound, up from the piece's 0.55. */
const ECHO_MIX = 0.75;
/** How much more each part sends to the echo, on top of its own send. */
const ECHO_SEND_BOOST = 0.15;

export function arrange(piece: Piece): Piece {
  return {
    ...piece,
    parts: piece.parts
      .filter((part) => part.snd !== "pulse")
      .map((part) => ({
        ...part,
        send: Math.min(1, part.send + ECHO_SEND_BOOST),
      })),
    echoFb: ECHO_FEEDBACK,
    echoMix: ECHO_MIX,
    space: 1,
  };
}
