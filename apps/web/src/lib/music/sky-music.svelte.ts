/**
 * The site's music: Kelp Procession, made in Hocket Walk and synthesised live
 * by its player (hocket-player.js), following the page's sky — whole but for
 * a quarter of an hour either side of sunset, when it thins to its drone and
 * fills back in (sunset-song.ts).
 *
 * Off until the reader turns it on, which is remembered on the device.
 * Browsers start audio only from a gesture, so a page with the music's
 * switch arms it (`arm`), and once turned on it starts at the reader's
 * first press, tap or key there — or at once, where the browser already
 * allows audio. Safari, on an iPhone or iPad, never allows it sooner.
 *
 * The switch shows whether the song can be heard (`playing`), not whether
 * it is meant to play: until a gesture lets it start, it is silent, and the
 * switch says so. So a press of the switch starts a silent song — it is a
 * gesture too — and stops one that is playing, which is what the reader
 * sees it offer either way. Its press is left out of the gestures that
 * start the song, so the two never both act on it.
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
import { arrange, SPEED } from "./arrangement";

/** Where turning the music on is remembered. */
const ON_KEY = "music-on";

/** Where the music used to remember being turned off, when it played unless
    turned off. Its absence can't tell a reader who turned the music back
    on from one who never touched it, so it is only cleared away. */
const LEGACY_OFF_KEY = "music-off";

/** Marks the music's own switch, whose press is never taken as the gesture
    that starts it. */
export const MUSIC_SWITCH_ATTR = "data-music-switch";

/** How long the song takes to fade in or out. */
const FADE_MS = 600;

/** The level the song fades up to, as a gain on the player's own output:
    about 8 dB under it, to sit behind the page rather than over it. */
const VOLUME = 0.4;

/** How long after a stop's fade has begun the context is suspended, once
    the player has stopped and its drone has died away, so a silent song
    spends no power. */
const SUSPEND_AFTER_MS = 3000;

/** Events that let a page start audio, across browsers. */
const GESTURES = ["pointerdown", "pointerup", "touchend", "keydown", "click"];

/** Whether the song is meant to play: the reader's choice. */
let enabled = $state(false);
/** Whether it can be heard: started, and the browser letting it play. */
let playing = $state(false);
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
  /** Whether the song can be heard: false while it waits for a gesture to
      let it start, and from the moment a stop begins its fade. */
  get playing() {
    return playing;
  },

  /** Reads the reader's choice and, if they have turned the music on,
      starts it at the first chance the browser gives. Once per visit; later calls do
      nothing. */
  arm() {
    if (armed) return;
    armed = true;
    enabled = readOn();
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

  /** Stops the song where it is playing, else starts it, remembering the
      choice. Call from the switch's click, which is the gesture a silent
      song may be waiting on. */
  toggle() {
    enabled = !playing;
    writeOn(enabled);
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
  /* Follows the context, which moves on its own: Chrome makes one
     suspended and lets it run a moment later where audio is allowed
     without a gesture, which starts the song here rather than relying on
     having caught it running; and Safari suspends it when the page goes to
     the background, and the switch shows the song silent until it runs
     again. */
  context.onstatechange = () => {
    const running = context?.state === "running";
    if (running) stopListening();
    if (running && enabled && !player?.playing) play();
    playing = running && enabled && !!player?.playing;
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
    .then(({ HocketPlayer, KELP_PROCESSION, decodeHocketCode }) => {
      player ??= new HocketPlayer(arrange(decodeHocketCode(KELP_PROCESSION)), {
        context: ctx,
        destination: fader!,
        speed: SPEED,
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
  playing = context?.state === "running";
  fadeTo(VOLUME);
}

function stop() {
  playing = false;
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
   music then stays off, and an on lasts the visit. */
function readOn() {
  try {
    localStorage.removeItem(LEGACY_OFF_KEY);
    return localStorage.getItem(ON_KEY) === "1";
  } catch {
    return false;
  }
}

function writeOn(on: boolean) {
  try {
    if (on) localStorage.setItem(ON_KEY, "1");
    else localStorage.removeItem(ON_KEY);
  } catch {
    /* See readOn. */
  }
}
