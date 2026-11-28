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
 *
 * However it starts or stops — at the first gesture, at once, or from the
 * switch — the song fades in and out (`FADE_MS`), through a gain of its own
 * between the player and the speakers. A stop fades first and only then
 * stops the player, so the song dies away mid-phrase rather than being cut,
 * and turning it back on during the fade just brings it back up.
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

/** How long the song takes to fade in or out. */
const FADE_MS = 600;

/** How long after a stop's fade has begun the context is suspended, once
    the player has stopped and its drone has died away, so a silent song
    spends no power. */
const SUSPEND_AFTER_MS = 3000;

/** Events that let a page start audio, across browsers. */
const GESTURES = ["pointerdown", "pointerup", "touchend", "keydown", "click"];

let enabled = $state(true);
let armed = false;
let presence = 1;
let context: AudioContext | null = null;
/** The song's fade, between the player and the speakers. */
let fader: GainNode | null = null;
let player: HocketPlayer | null = null;
let playerModule: Promise<typeof import("./hocket-player.js")> | null = null;
let stopTimer: ReturnType<typeof setTimeout> | undefined;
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
  if (context) return true;
  try {
    context = new AudioContext({ latencyHint: "interactive" });
  } catch {
    return false;
  }
  fader = context.createGain();
  fader.gain.value = 0;
  fader.connect(context.destination);
  context.onstatechange = () => {
    if (context?.state === "running") stopListening();
  };
  return true;
}

/** Fades the song to `level` from wherever it stands, even partway through
    another fade. */
function fadeTo(level: number) {
  if (!context || !fader) return;
  const gain = fader.gain;
  const now = context.currentTime;
  /* Pinned where it is now, which a ramp needs to start from: it runs from
     the last event before it, and a fade long finished would otherwise be
     that event, leaving this one all but over before it begins. The fade
     under way, if any, is held first (`cancelAndHoldAtTime`, which Firefox
     lacks), so cutting it short can't snap the gain back to where it
     began. */
  const at = gain.value;
  if (gain.cancelAndHoldAtTime) gain.cancelAndHoldAtTime(now);
  else gain.cancelScheduledValues(now);
  gain.setValueAtTime(at, now);
  gain.linearRampToValueAtTime(level, now + FADE_MS / 1000);
}

/** Starts the song: at once where the player has loaded, as it has by the
    time most readers first touch the page. */
function play() {
  clearTimeout(stopTimer);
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
        destination: fader!,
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
  /* Returns at once where the player is still going: turned back on while
     fading out, before the stop had stopped it. */
  await p.start();
  /* Turned off while starting, which the player doesn't know about. */
  if (!enabled) return stop();
  fadeTo(1);
}

function stop() {
  clearTimeout(stopTimer);
  clearTimeout(suspendTimer);
  fadeTo(0);
  stopTimer = setTimeout(() => {
    if (!enabled) player?.stop();
  }, FADE_MS);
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
