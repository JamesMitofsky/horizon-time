/**
 * The service worker: keeps the device's place current, keeps the reading
 * on the toolbar button, and opens the options page for the gutter's
 * prompts (content scripts can't open it themselves).
 *
 * A service worker has no `navigator.geolocation`, so it asks an offscreen
 * document, as Chrome's guide to geolocation in extensions lays out, and
 * closes it once answered. Chrome grants the `geolocation` permission to the
 * extension at install, so this never prompts; the system's own location
 * setting for Chrome still applies, and when it refuses, the last place
 * stays.
 *
 * Chrome may clear alarms when it restarts, so every start of the worker
 * makes sure the hourly one is there.
 */
import { horizonTime } from "@horizon-time/core";
import { badgeFor } from "./badge.ts";
import { handle, keepAll, type CalendarRequest } from "./calendar.ts";
import {
  coarsen,
  onSettingsChanged,
  REFRESH_MINUTES,
  readSettings,
  writeSettings,
  type LocationReply,
  type Message,
} from "./settings.ts";

const OFFSCREEN_PATH = "offscreen.html";
const REFRESH_ALARM = "refresh-location";
const READING_ALARM = "reading";
const KEEP_ALARM = "keep-tethers";
/** How often the keeper looks over tethered events: often enough that a
    repeat's next three months stay placed, and that an event the person
    moved to another date in Calendar soon keeps to the sun there. */
const KEEP_MINUTES = 6 * 60;

/**
 * Puts the reading now on the toolbar button and sets an alarm for when it
 * next changes, which `changesAt` says: the reading's own minute, or the
 * switch at a phase's midpoint. Chrome fires an alarm no sooner than 30
 * seconds after it's set, and may fire it later, so an alarm is taken as a
 * prompt to read again, not as the moment of the change; once a minute the
 * badge can trail the reading by a few seconds.
 */
async function updateBadge() {
  const { place } = await readSettings();
  const reading = place ? horizonTime(new Date(), place) : null;
  const { text, colour } = badgeFor(reading);
  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color: colour });
  await chrome.action.setBadgeTextColor?.({ color: "#ffffff" });
  if (reading)
    await chrome.alarms.create(READING_ALARM, {
      when: reading.changesAt.getTime(),
    });
  else await chrome.alarms.clear(READING_ALARM);
}

let refreshing: Promise<boolean> | null = null;

/** Asks for the device's place and keeps it. Resolves to whether there's a
    place to show. */
function refreshLocation(): Promise<boolean> {
  refreshing ??= (async () => {
    try {
      const reply = await askOffscreen();
      if (!reply.ok) {
        console.warn("Horizon Time: no location from Chrome:", reply.error);
        return (await readSettings()).place !== null;
      }
      await writeSettings({
        place: {
          latitude: coarsen(reply.latitude),
          longitude: coarsen(reply.longitude),
          at: Date.now(),
        },
      });
      return true;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

async function askOffscreen(): Promise<LocationReply> {
  const url = chrome.runtime.getURL(OFFSCREEN_PATH);
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ["OFFSCREEN_DOCUMENT"],
    documentUrls: [url],
  });
  if (contexts.length === 0)
    await chrome.offscreen.createDocument({
      url: OFFSCREEN_PATH,
      // Older Chromes predate the GEOLOCATION reason; Chrome's guide falls
      // back to DOM_SCRAPING for them, explained in the justification.
      reasons: [
        chrome.offscreen.Reason.GEOLOCATION ??
          chrome.offscreen.Reason.DOM_SCRAPING,
      ],
      justification:
        "Finds where the person is, to work out their sunrise and sunset.",
    });
  try {
    return await chrome.runtime.sendMessage({
      target: "offscreen",
      type: "get-location",
    });
  } finally {
    await chrome.offscreen.closeDocument().catch(() => {});
  }
}

/** Creates the worker's repeating alarms where they're missing. Creating
    one that exists would restart its period, so it's left alone. */
async function ensureAlarm() {
  if (!(await chrome.alarms.get(REFRESH_ALARM)))
    await chrome.alarms.create(REFRESH_ALARM, {
      periodInMinutes: REFRESH_MINUTES,
    });
  if (!(await chrome.alarms.get(KEEP_ALARM)))
    await chrome.alarms.create(KEEP_ALARM, { periodInMinutes: KEEP_MINUTES });
}

void ensureAlarm();
void updateBadge();
onSettingsChanged(() => void updateBadge());

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  await ensureAlarm();
  const hasPlace = await refreshLocation();
  // Where Chrome can't say where the device is, the options page asks.
  if (reason === "install" && !hasPlace) await chrome.runtime.openOptionsPage();
});

chrome.runtime.onStartup.addListener(() => {
  void refreshLocation();
  void keepAll();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === REFRESH_ALARM) void refreshLocation();
  if (alarm.name === READING_ALARM) void updateBadge();
  if (alarm.name === KEEP_ALARM) void keepAll();
});

chrome.runtime.onMessage.addListener(
  (message: Message | CalendarRequest, _sender, respond) => {
    switch (message.type) {
      case "calendar":
        handle(message).then(respond);
        return true;
      case "open-options":
        void chrome.runtime.openOptionsPage();
        return false;
      case "refresh-location":
        // Answered asynchronously, which `return true` tells Chrome to wait for.
        refreshLocation().then(respond);
        return true;
    }
    return false;
  },
);
