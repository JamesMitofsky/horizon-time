/**
 * The page the service worker opens to reach `navigator.geolocation`, which
 * workers don't have. It answers one request and is closed.
 */
import type { LocationReply } from "./settings.ts";

chrome.runtime.onMessage.addListener((message, _sender, respond) => {
  if (message?.target !== "offscreen" || message.type !== "get-location")
    return false;
  navigator.geolocation.getCurrentPosition(
    ({ coords }) =>
      respond({
        ok: true,
        latitude: coords.latitude,
        longitude: coords.longitude,
      } satisfies LocationReply),
    (error) =>
      respond({ ok: false, error: error.message } satisfies LocationReply),
    // A city's worth of accuracy is all the sun needs, and a recent fix is
    // as good as a new one.
    { enableHighAccuracy: false, maximumAge: 15 * 60_000, timeout: 30_000 },
  );
  return true;
});
