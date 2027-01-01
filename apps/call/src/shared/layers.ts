// Which simulcast layer each tile pulls, and whether it pulls video at all.
// The SFU forwards whatever RID a subscriber asks for and falls back to a
// lower one under bandwidth pressure; picking the RID is ours.
//
// A tile asks for the smallest layer that fills its picture on the
// reader's screen, measured in device pixels (a 500 px tile on a Retina
// display shows 1000 pixels), and the plan as a whole keeps to a downlink
// budget: past it, tiles step down a layer at a time, the least important
// first, until it fits.

import type { Profile, Rid } from "./protocol.ts";

/** The long side of a picture, in device pixels, up to which `q` and then
 * `h` are pulled; anything larger pulls `f`. transport.ts publishes `f` at
 * the camera's own size, `h` at half and `q` at a quarter, so from a 1080p
 * camera `q` is 480 pixels wide and `h` 960, and these are never
 * stretched; from a 720p camera they're 320 and 640, stretched at most
 * one and a half times. Receivers can't tell the two cameras apart, so
 * the bounds hold for both. */
export const Q_UP_TO = 480;
export const H_UP_TO = 960;

/** Each layer's cap, in bits a second: transport.ts sends no more, and
 * the budget below counts each pulled layer at it. The lower layers
 * mostly run under theirs, since libwebrtc holds a layer below the top to
 * its own target for its size (webrtc's video/config/simulcast.cc), so
 * the budget errs on the safe side. */
export const LAYER_COST: Readonly<Record<Rid, number>> = {
  f: 2_500_000,
  h: 800_000,
  q: 250_000,
};

/** A shared screen's cap, in bits a second (transport.ts), which a viewer
 * watching it sets aside from the budget below. */
export const SCREEN_COST = 2_500_000;

/** The video a viewer pulls at most, in bits a second: the spec's minimum
 * connection (5 Mbps down) less audio and headroom. A screen being watched
 * comes out of it first. */
export const DOWNLINK_BUDGET = 4_500_000;

/** In Audio-first, how many recent speakers besides the current one keep
 * a thumbnail. */
export const AUDIO_FIRST_THUMBNAILS = 3;

export interface Tile {
  participantId: string;
  /** The picture's rendered size in device pixels: CSS pixels times
   * `devicePixelRatio`. */
  width: number;
  height: number;
  /** On screen and not hidden. Off-screen tiles pull no video (C-5). */
  visible: boolean;
}

const LOWER: Readonly<Record<Rid, Rid | null>> = { f: "h", h: "q", q: null };

/** The smallest layer that fills a picture of this size. */
export function ridForSize(width: number, height: number): Rid {
  const long = Math.max(width, height);
  return long <= Q_UP_TO ? "q" : long <= H_UP_TO ? "h" : "f";
}

export interface PlanOptions {
  /** The connection is below the supported minimum: pull only the active
   * speaker's lowest layer, so audio keeps what bandwidth there is. */
  degraded?: boolean;
  /** Bits a second already spoken for, such as a shared screen. */
  reserved?: number;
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
  { degraded = false, reserved = 0 }: PlanOptions = {},
): Map<string, Rid | null> {
  const plan = new Map<string, Rid | null>();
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
    if (profile === "economy") {
      plan.set(tile.participantId, "q");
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
    plan.set(tile.participantId, ridForSize(tile.width, tile.height));
  }
  if (profile === "standard" && !degraded)
    keepToBudget(plan, tiles, speakers, DOWNLINK_BUDGET - reserved);
  return plan;
}

/** Steps tiles down a layer at a time until the plan costs no more than
 * `budget`: first whoever has spoken least recently (never having spoken
 * counts as least recent), the smaller picture first among equals, and
 * the active speaker last. Every tile keeps at least `q`, which the SFU
 * can drop further for a viewer whose bandwidth is short. */
function keepToBudget(
  plan: Map<string, Rid | null>,
  tiles: readonly Tile[],
  speakers: readonly string[],
  budget: number,
): void {
  const cost = () =>
    [...plan.values()].reduce(
      (sum, rid) => sum + (rid ? LAYER_COST[rid] : 0),
      0,
    );
  const rank = (id: string) => {
    const i = speakers.indexOf(id);
    return i < 0 ? Infinity : i;
  };
  const order = tiles
    .filter((t) => plan.get(t.participantId))
    .sort(
      (a, b) =>
        rank(b.participantId) - rank(a.participantId) ||
        a.width * a.height - b.width * b.height,
    );
  while (cost() > budget) {
    // The first in order that can still step down. Stepping each in turn,
    // rather than one to the bottom, keeps tiles of a size alike.
    const best = Math.max(
      ...order.map((t) => LAYER_COST[plan.get(t.participantId)!]),
    );
    const next = order.find((t) => {
      const rid = plan.get(t.participantId)!;
      return LAYER_COST[rid] === best && LOWER[rid];
    });
    if (!next) return;
    plan.set(next.participantId, LOWER[plan.get(next.participantId)!]);
  }
}
