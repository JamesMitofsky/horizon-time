// Which simulcast layer each tile pulls, and whether it pulls video at all.
// The SFU forwards whatever RID a subscriber asks for and falls back to a
// lower one under bandwidth pressure; picking the RID is ours.

import type { Profile, Rid } from "./protocol.ts";

/** Tiles narrower than this get the 180p layer. */
export const SMALL_TILE_WIDTH = 400;
/** A tile at least this wide gets the 720p layer, when it's the only one
 * on screen: a call of two, on a screen with room for it. One large tile at
 * most, as speaker view had in the spec's budget. */
export const LARGE_TILE_WIDTH = 960;
/** In Audio-first, how many recent speakers besides the current one keep
 * a thumbnail. */
export const AUDIO_FIRST_THUMBNAILS = 3;

export interface Tile {
  participantId: string;
  /** Rendered width in CSS pixels. */
  width: number;
  /** On screen and not hidden. Off-screen tiles pull no video (C-5). */
  visible: boolean;
}

/** `alone`: the tile is the only one on screen. */
export function ridForTile(tile: Tile, profile: Profile, alone: boolean): Rid {
  if (profile === "economy") return "q";
  if (alone && tile.width >= LARGE_TILE_WIDTH) return "f";
  return tile.width < SMALL_TILE_WIDTH ? "q" : "h";
}

/**
 * The layer each tile's camera should be pulled at, or null to pull no
 * camera video for it. `speakers` is the active speaker first, then the
 * most recent previous speakers, most recent first.
 */
export function videoPlan(
  tiles: readonly Tile[],
  profile: Profile,
  speakers: readonly string[],
  /** The connection is below the supported minimum: pull only the active
   * speaker's lowest layer, so audio keeps what bandwidth there is. */
  degraded = false,
): Map<string, Rid | null> {
  const plan = new Map<string, Rid | null>();
  const alone = tiles.filter((t) => t.visible).length === 1;
  for (const tile of tiles) {
    if (!tile.visible) {
      plan.set(tile.participantId, null);
      continue;
    }
    if (degraded) {
      plan.set(
        tile.participantId,
        tile.participantId === speakers[0] ? "q" : null,
      );
      continue;
    }
    if (profile === "audio-first") {
      const rank = speakers.indexOf(tile.participantId);
      plan.set(
        tile.participantId,
        rank === 0
          ? "h"
          : rank > 0 && rank <= AUDIO_FIRST_THUMBNAILS
            ? "q"
            : null,
      );
      continue;
    }
    plan.set(tile.participantId, ridForTile(tile, profile, alone));
  }
  return plan;
}
