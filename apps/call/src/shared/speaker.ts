// The active speaker (F-3), from the audio levels each browser reads off
// the tracks it receives (`RTCRtpReceiver.getSynchronizationSources()`),
// so no server feed is needed. Levels are smoothed and a new speaker has to
// hold the floor for a moment, or the highlight flickers on every cough.

/** Below this smoothed level (0 to 1, linear) nobody is speaking. */
export const SPEAKING_LEVEL = 0.02;
/** A challenger must be louder than the current speaker this long. */
export const HOLD_MS = 600;
/** Weight of each new reading in the moving average. */
const SMOOTHING = 0.3;
const RECENT = 4;

export class SpeakerTracker {
  #levels = new Map<string, number>();
  #current: string | null = null;
  #challenger: { id: string; since: number } | null = null;
  #recent: string[] = [];

  /** Feed one reading per participant; returns the active speaker. */
  update(levels: ReadonlyMap<string, number>, now: number): string | null {
    for (const [id, level] of levels) {
      const prev = this.#levels.get(id) ?? 0;
      this.#levels.set(id, prev + SMOOTHING * (level - prev));
    }
    for (const id of this.#levels.keys()) {
      if (!levels.has(id)) this.#levels.delete(id);
    }
    if (this.#current && !this.#levels.has(this.#current)) this.#current = null;

    let loudest: string | null = null;
    let loudestLevel = SPEAKING_LEVEL;
    for (const [id, level] of this.#levels) {
      if (level > loudestLevel) {
        loudest = id;
        loudestLevel = level;
      }
    }
    if (loudest === null || loudest === this.#current) {
      this.#challenger = null;
      return this.#current;
    }
    if (this.#current === null) {
      this.#promote(loudest);
      return this.#current;
    }
    if (this.#challenger?.id !== loudest) {
      this.#challenger = { id: loudest, since: now };
    } else if (now - this.#challenger.since >= HOLD_MS) {
      this.#promote(loudest);
    }
    return this.#current;
  }

  /** The active speaker, then earlier speakers, most recent first. */
  get speakers(): readonly string[] {
    return this.#recent.filter((id) => this.#levels.has(id));
  }

  #promote(id: string): void {
    this.#current = id;
    this.#challenger = null;
    this.#recent = [id, ...this.#recent.filter((r) => r !== id)].slice(
      0,
      RECENT,
    );
  }
}
