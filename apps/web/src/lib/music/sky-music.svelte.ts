/**
 * The site's music: Kelp Procession, made in Hocket Walk and synthesised live
 * by its player (hocket-player.js), following the page's sky — whole but for
 * a quarter of an hour either side of sunset, when it thins to its drone and
 * fills back in (sunset-song.ts).
 *
 * On unless the reader has turned it off, which is remembered on the device.
 * Browsers start audio only from a gesture, so a page with the music's
 * switch arms it (`arm`), and it starts at the reader's first press, tap or
 * key there — or at once, where the browser already allows audio. A press
 * of the switch itself is left out, so turning the music off before it has
 * started never starts it.
 *
 * The audio context is made after the page has loaded and resumed within the
 * gesture's handler, since Safari counts a gesture only while its handler
 * runs; the player is fetched in that same idle moment, so a gesture finds
 * it ready and starts it without waiting.
 *
 * One player for the whole visit, held here rather than in a component, so
 * it plays on across the site's navigations (Base.astro's `ClientRouter`)
 * while the switches on each page come and go. The sky tells it the moment
 * it is drawn for (PageSky.svelte), so on the planner the song follows the
 * moment being planned, as the sky does.
 */
import type { HocketPlayer } from "./hocket-player.js";
import type { SkyMoment } from "../page-sky.svelte";
import { afterPageLoad } from "../after-page-load";
import { songPresence } from "./sunset-song";

/** Where turning the music off is remembered. */
const OFF_KEY = "music-off";

/** Marks the music's own switch, whose press is never taken as the gesture
    that starts it. */
export const MUSIC_SWITCH_ATTR = "data-music-switch";

/** How long after stopping the context is suspended, once the drone's fade
    and the reverb's tail have run out, so a silent song spends no power. */
const SUSPEND_AFTER_MS = 4000;

/** Events that let a page start audio, across browsers. */
const GESTURES = ["pointerdown", "pointerup", "touchend", "keydown", "click"];

let enabled = $state(true);
let armed = false;
let presence = 1;
let context: AudioContext | null = null;
let player: HocketPlayer | null = null;
let playerModule: Promise<typeof import("./hocket-player.js")> | null = null;
let suspendTimer: ReturnType<typeof setTimeout> | undefined;

export const skyMusic = {
  /** Whether the music is on, as the reader has it: true while it waits for
      a gesture to start, too. */
  get enabled() {
    return enabled;
  },

  /** Reads the reader's choice and, unless it is off, starts the music at
      the first chance the browser gives. Once per visit; later calls do
      nothing. */
  arm() {
    if (armed) return;
    armed = true;
    enabled = !readOff();
    for (const type of GESTURES) {
      window.addEventListener(type, onGesture, { capture: true });
    }
    afterPageLoad(() => {
      if (!enabled) return;
      void loadPlayer().catch(() => (playerModule = null));
      if (!makeContext()) return;
      /* Already allowed — the browser trusts the site, or a gesture came
         first — so there is nothing to wait for. */
      if (context!.state === "running") play();
    });
  },

  /** Turns the music off, or back on. Call from the switch's click. */
  toggle() {
    enabled = !enabled;
    writeOff(!enabled);
    if (enabled) play();
    else stop();
  },

  /** The sky's moment, or null for none, which plays the song whole. */
  follow(moment: SkyMoment | null) {
    presence = moment ? songPresence(moment.at, moment.place) : 1;
    player?.setDaylight(presence);
  },
};

function onGesture(event: Event) {
  if (!enabled) return;
  if (
    event.target instanceof Element &&
    event.target.closest(`[${MUSIC_SWITCH_ATTR}]`)
  )
    return;
  play();
  if (context?.state === "running") stopListening();
}

function stopListening() {
  for (const type of GESTURES) {
    window.removeEventListener(type, onGesture, { capture: true });
  }
}

const loadPlayer = () => (playerModule ??= import("./hocket-player.js"));

function makeContext() {
  try {
    context ??= new AudioContext({ latencyHint: "interactive" });
    context.onstatechange = () => {
      if (context?.state === "running") stopListening();
    };
    return true;
  } catch {
    return false;
  }
}

/** Starts the song: at once where the player has loaded, as it has by the
    time most readers first touch the page. */
function play() {
  clearTimeout(suspendTimer);
  if (!makeContext()) return;
  const ctx = context!;
  /* Lets an iPhone play through its silent switch, where Safari has the
     Audio Session API. */
  try {
    const { audioSession } = navigator as { audioSession?: { type: string } };
    if (audioSession) audioSession.type = "playback";
  } catch {
    /* Optional. */
  }
  void ctx.resume().catch(() => {});
  if (player) {
    void startPlayer(player);
    return;
  }
  loadPlayer()
    .then(({ HocketPlayer, KELP_PROCESSION }) => {
      player ??= new HocketPlayer(KELP_PROCESSION, {
        context: ctx,
        daylight: presence,
      });
      return startPlayer(player);
    })
    .catch(() => {
      /* Offline, or the browser refused: tried again at the next gesture,
         which is still listened for while the context isn't running. */
      playerModule = null;
    });
}

async function startPlayer(p: HocketPlayer) {
  if (!enabled) return;
  p.setDaylight(presence);
  await p.start();
  /* Turned off while starting, which the player doesn't know about. */
  if (!enabled) stop();
}

function stop() {
  player?.stop();
  clearTimeout(suspendTimer);
  suspendTimer = setTimeout(() => {
    if (!enabled) void context?.suspend();
  }, SUSPEND_AFTER_MS);
}

/* Storage can be unavailable (a private window, blocked site data); the
   music then plays, and an off lasts the visit. */
function readOff() {
  try {
    return localStorage.getItem(OFF_KEY) === "1";
  } catch {
    return false;
  }
}

function writeOff(off: boolean) {
  try {
    if (off) localStorage.setItem(OFF_KEY, "1");
    else localStorage.removeItem(OFF_KEY);
  } catch {
    /* See readOff. */
  }
}
