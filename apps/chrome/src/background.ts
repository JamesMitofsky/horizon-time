/**
 * The service worker: keeps the device's place current, and opens the
 * options page for the action button and for the gutter's prompt to set a
 * place (content scripts can't open it themselves).
 *
 * A service worker has no `navigator.geolocation`, so it asks an offscreen
 * document, as Chrome's guide to geolocation in extensions lays out, and
 * closes it once answered. Chrome grants the `geolocation` permission to the
 * extension at install, so this never prompts; the system's own location
 * setting for Chrome still applies, and when it refuses, the person can type
 * a place in instead.
 */
import {
  coarsen,
  readSettings,
  writeSettings,
  type LocationReply,
  type Message,
} from "./settings.ts";

const OFFSCREEN_PATH = "offscreen.html";
const REFRESH_ALARM = "refresh-location";
/** How often the device's place is asked for again, for someone travelling. */
const REFRESH_MINUTES = 60;

let refreshing: Promise<boolean> | null = null;

/** Asks for the device's place and keeps it, unless one was typed in.
    Resolves to whether there's a place to show. */
function refreshLocation(): Promise<boolean> {
  refreshing ??= (async () => {
    try {
      const { place } = await readSettings();
      if (place?.source === "typed") return true;
      const reply = await askOffscreen();
      if (!reply.ok) {
        console.warn("Horizon Time: no location from Chrome:", reply.error);
        return place !== null;
      }
      // A place typed in while Chrome was finding this one wins.
      if ((await readSettings()).place?.source === "typed") return true;
      await writeSettings({
        place: {
          latitude: coarsen(reply.latitude),
          longitude: coarsen(reply.longitude),
          source: "device",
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

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  await chrome.alarms.create(REFRESH_ALARM, {
    periodInMinutes: REFRESH_MINUTES,
  });
  const hasPlace = await refreshLocation();
  // Where Chrome can't say where the device is, the options page asks.
  if (reason === "install" && !hasPlace) await chrome.runtime.openOptionsPage();
});

chrome.runtime.onStartup.addListener(() => void refreshLocation());

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === REFRESH_ALARM) void refreshLocation();
});

chrome.action.onClicked.addListener(
  () => void chrome.runtime.openOptionsPage(),
);

chrome.runtime.onMessage.addListener((message: Message, _sender, respond) => {
  switch (message.type) {
    case "open-options":
      void chrome.runtime.openOptionsPage();
      return false;
    case "refresh-location":
      // Answered asynchronously, which `return true` tells Chrome to wait for.
      refreshLocation().then(respond);
      return true;
  }
  return false;
});
