/**
 * The call's own sky: Horizon Time averaged over everyone in the call, so
 * the page behind the tiles is the call's shared moment rather than the
 * reader's alone, and moves as people join and leave.
 *
 * Horizon Time can't be averaged as it reads. `4:00 pastrise` and
 * `3:00 tilset` are counts from different crossings, and a reading's minutes
 * mean a different share of the day in Oslo in December than in Lagos. What
 * the readings have in common is where each person stands in their own sun
 * cycle, so that's what's averaged: each person's place in the cycle as an
 * angle, the daytime filling the first half turn from sunrise (0) to sunset
 * (π) and the night the second, from sunset back round to sunrise (2π). Each
 * half is spread evenly over its own length, so the middle of anyone's day
 * is a quarter turn wherever they are, and each of Horizon Time's four
 * labels holds a quarter of the circle: pastrise, tilset, pastset, tilrise.
 *
 * The cycle wraps, so the angles are averaged as a circle's are (the
 * circular mean): each is a unit vector, the vectors are summed, and the
 * average is the sum's direction. A plain mean of the angles would put
 * someone ten minutes before sunrise and someone ten minutes after it at
 * midnight-ish, half a turn from both; the circular mean puts them at
 * sunrise. Where the vectors cancel (two people exactly half a cycle apart,
 * one at midday and one at midnight) there is no average to draw, and the
 * sum's direction swings fast as it nears zero, which is that case's nature,
 * not a fault: the sky then eases between where it was and where it goes.
 *
 * The average is a place in the cycle, and a sky needs a moment and a place
 * to read the sun's height at, so it's drawn over the reader's own place, at
 * the moment in their current cycle that stands at the average. Alone in a
 * call, that's their own sky now, the one they joined from. Each reader sees
 * the same Horizon Time behind the call, read on their own sun's path: a
 * reader near the pole sees a longer twilight than one near the equator for
 * the same place in the cycle, as they would outside.
 */
import {
  horizonFlipside,
  horizonTime,
  type HorizonCoordinates,
} from "@horizon-time/core";

const TAU = 2 * Math.PI;

/** Below this resultant length (the summed vectors' length over their
    count, 1 when everyone agrees) the average has no direction worth
    drawing. Only near-exact cancellation gets here. */
const MIN_RESULTANT = 1e-6;

/** The crossings either side of `at`, from Horizon Time's own reading and
    its flipside, which count from and to the same pair of crossings: the
    elapsed one from the crossing just passed, the countdown to the next. */
function bracket(at: Date, place: HorizonCoordinates) {
  const reading = horizonTime(at, place);
  const flipside = horizonFlipside(at, place);
  if (!reading || !flipside) return null;
  const [previous, next] =
    reading.direction === "elapsed" ? [reading, flipside] : [flipside, reading];
  return {
    start: previous.crossing.getTime(),
    end: next.crossing.getTime(),
    /** The angle the phase starts at: 0 for the day, π for the night. */
    base: previous.crossingKind === "sunrise" ? 0 : Math.PI,
  };
}

/** Where `at` stands in the sun cycle at `place`, as an angle in [0, 2π):
    sunrise 0, sunset π. Null where the sun doesn't cross the horizon both
    ways around `at` (past the polar circles), as Horizon Time is. */
export function cycleAngle(at: Date, place: HorizonCoordinates): number | null {
  const b = bracket(at, place);
  if (!b) return null;
  return b.base + (Math.PI * (at.getTime() - b.start)) / (b.end - b.start);
}

/** The circular mean of `angles`, in [0, 2π), or null for none, or for
    angles that cancel out. */
export function circularMean(angles: readonly number[]): number | null {
  if (angles.length === 0) return null;
  let x = 0;
  let y = 0;
  for (const a of angles) {
    x += Math.cos(a);
    y += Math.sin(a);
  }
  if (Math.hypot(x, y) / angles.length < MIN_RESULTANT) return null;
  return (Math.atan2(y, x) + TAU) % TAU;
}

/** `angle` brought into (-π, π]. */
const signed = (angle: number) => {
  const a = (((angle + Math.PI) % TAU) + TAU) % TAU;
  return a === 0 ? Math.PI : a - Math.PI;
};

/** The moment nearest `around` (within half a cycle either way) at which
    the sun cycle at `place` stands at `angle`. Within a phase the angle
    runs evenly with the clock, as `cycleAngle` spreads it; a moment in the
    neighbouring phase is found by stepping over the crossing between them,
    and half a cycle never reaches further than that one. Null where the sun
    doesn't cross the horizon. */
export function momentAtAngle(
  angle: number,
  place: HorizonCoordinates,
  around: Date,
): Date | null {
  let at = around.getTime();
  // Three steps at most: half a cycle crosses one crossing, and a target
  // that lands on one exactly may take another to settle.
  for (let step = 0; step < 3; step++) {
    const b = bracket(new Date(at), place);
    if (!b) return null;
    const here = b.base + (Math.PI * (at - b.start)) / (b.end - b.start);
    const goal = here + signed(angle - here);
    if (goal > b.base + Math.PI) {
      at = b.end; // the next phase opens on its crossing
    } else if (goal < b.base) {
      at = b.start - 1; // the last instant of the phase before
    } else {
      return new Date(
        Math.round(b.start + ((goal - b.base) / Math.PI) * (b.end - b.start)),
      );
    }
  }
  return null;
}

/** Someone in the call, as the sky counts them: who, and where, if known. */
export interface Attendee {
  id: string;
  place: HorizonCoordinates | null;
}

/** The sky to draw behind the call: `at` over `place`. */
export interface CallSkyMoment {
  at: Date;
  place: HorizonCoordinates;
}

/**
 * The call's average Horizon Time at `now`, as a moment over the reader's
 * place (see above), or null where there's none to draw: nobody in the call
 * placed where the sun crosses the horizon, or everyone's angles cancelling.
 * Everyone placed counts the same, the reader included, as does anyone
 * inside their reconnect grace period, who is still in the call. Where the
 * reader themselves has no place to read the sky over, it's read over the
 * first person in `people` who has.
 */
export function meanSky(
  now: Date,
  people: readonly Attendee[],
  readerId: string | null,
): CallSkyMoment | null {
  const placed = people.flatMap(({ id, place }) => {
    const angle = place && cycleAngle(now, place);
    return place && angle !== null ? [{ id, place, angle }] : [];
  });
  const mean = circularMean(placed.map((p) => p.angle));
  const over = placed.find((p) => p.id === readerId) ?? placed[0];
  if (mean === null || !over) return null;
  const at = momentAtAngle(mean, over.place, now);
  return at && { at, place: over.place };
}

/** Whether two rosters hold the same people at the same places, in the same
    order: all `meanSky` reads of them, so it gives the same sky for both. */
export const sameRoster = (
  a: readonly Attendee[],
  b: readonly Attendee[],
): boolean =>
  a.length === b.length &&
  a.every((p, i) => {
    const q = b[i];
    return (
      q !== undefined &&
      p.id === q.id &&
      p.place?.latitude === q.place?.latitude &&
      p.place?.longitude === q.place?.longitude
    );
  });
