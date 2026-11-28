/**
 * The site's music: Kelp Procession, made in Hocket Walk and synthesised live
 * by its player (hocket-player.js), following the page's sky — whole by day
 * and by night, down to its drone as the sun sets (sunset-song.ts).
 *
 * One player for the whole visit, held here rather than in a component, so
 * it plays on across the site's navigations (Base.astro's `ClientRouter`)
 * while the toggles on each page come and go. The sky tells it the moment it
 * is drawn for (PageSky.svelte), so on the planner the song follows the
 * moment being planned, as the sky does.
 *
 * The player is fetched only when the reader first asks for music, so it
 * costs the page nothing until then. Its audio context is made and resumed
 * within the click itself, before that fetch: browsers start audio only from
 * a gesture, and Safari counts one only while its handler runs, not after an
 * await.
 */
import type { HocketPlayer } from "./hocket-player.js";
import type { SkyMoment } from "../page-sky.svelte";
import { songPresence } from "./sunset-song";

/** How long after stopping the context is suspended, once the drone's fade
    and the reverb's tail have run out, so a paused song spends no power. */
const SUSPEND_AFTER_MS = 4000;

let playing = $state(false);
let presence = 1;
let context: AudioContext | null = null;
let player: HocketPlayer | null = null;
let suspendTimer: ReturnType<typeof setTimeout> | undefined;

export const skyMusic = {
  /** Whether the music is on: true from the click, while it loads too. */
  get playing() {
    return playing;
  },

  /** Turns the music on or off. Call from the click that asks for it. */
  toggle() {
    if (playing) stop();
    else start();
  },

  /** The sky's moment, or null for none, which plays the song whole. */
  follow(moment: SkyMoment | null) {
    presence = moment ? songPresence(moment.at, moment.place) : 1;
    player?.setDaylight(presence);
  },
};

function start() {
  playing = true;
  clearTimeout(suspendTimer);
  try {
    context ??= new AudioContext({ latencyHint: "interactive" });
  } catch {
    playing = false;
    return;
  }
  /* Lets an iPhone play through its silent switch, where Safari has the
     Audio Session API; the player sets it too, but only once it has loaded. */
  try {
    const { audioSession } = navigator as { audioSession?: { type: string } };
    if (audioSession) audioSession.type = "playback";
  } catch {
    /* Optional. */
  }
  void context.resume();
  void begin(context);
}

async function begin(ctx: AudioContext) {
  try {
    const { HocketPlayer, KELP_PROCESSION } =
      await import("./hocket-player.js");
    if (!playing) return;
    player ??= new HocketPlayer(KELP_PROCESSION, {
      context: ctx,
      daylight: presence,
    });
    player.setDaylight(presence);
    await player.start();
    /* Turned off again while the player was starting, which it doesn't
       know about: `stop` found it not yet playing. */
    if (!playing) player.stop();
  } catch {
    /* The player couldn't be fetched (offline) or the browser refused the
       audio: the toggle goes back to off rather than claiming a song. */
    stop();
  }
}

function stop() {
  playing = false;
  player?.stop();
  clearTimeout(suspendTimer);
  suspendTimer = setTimeout(() => {
    if (!playing) void context?.suspend();
  }, SUSPEND_AFTER_MS);
}
