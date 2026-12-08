/**
 * The options page: where Horizon Time is read for, and which zone Google
 * Calendar keeps its hours in.
 *
 * It asks for the device's place itself, which an extension page can do with
 * the `geolocation` permission and no prompt of its own; the service worker
 * then keeps that place current while it's the one in use. A typed place is
 * never replaced.
 */
import { horizonFlipside, horizonTime } from "@horizon-time/core";
import {
  coarsen,
  onSettingsChanged,
  readSettings,
  writeSettings,
  type Settings,
} from "./settings.ts";
import { browserTimeZone } from "./zoned.ts";

const $ = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;

const status = $<HTMLParagraphElement>("place-status");
const reading = $<HTMLParagraphElement>("reading");
const useDevice = $<HTMLButtonElement>("use-device");
const deviceError = $<HTMLParagraphElement>("device-error");
const typedPlace = $<HTMLFormElement>("typed-place");
const latitude = $<HTMLInputElement>("latitude");
const longitude = $<HTMLInputElement>("longitude");
const timeZone = $<HTMLSelectElement>("time-zone");

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
const ago = (at: number) => {
  const minutes = Math.round((at - Date.now()) / 60_000);
  return Math.abs(minutes) < 60
    ? relative.format(minutes, "minute")
    : Math.abs(minutes) < 60 * 48
      ? relative.format(Math.round(minutes / 60), "hour")
      : relative.format(Math.round(minutes / 1440), "day");
};

function render(settings: Settings) {
  const { place } = settings;
  if (!place) {
    status.textContent =
      "No place yet. Use this device's location, or type one in.";
    reading.hidden = true;
  } else {
    const where = `${place.latitude.toFixed(2)}, ${place.longitude.toFixed(2)}`;
    status.textContent =
      place.source === "device"
        ? `This device's location, ${where}, found ${ago(place.at)}. Checked again every hour.`
        : `Typed in: ${where}.`;
    const now = new Date();
    const time = horizonTime(now, place);
    const flipside = horizonFlipside(now, place);
    reading.hidden = false;
    reading.textContent = time
      ? `Now there: ${time.display} ${time.label}` +
        (flipside ? ` (${flipside.display} ${flipside.label})` : "")
      : "The sun doesn't rise and set there today.";
    if (document.activeElement !== latitude)
      latitude.value = String(place.latitude);
    if (document.activeElement !== longitude)
      longitude.value = String(place.longitude);
  }
  timeZone.value = settings.timeZone;
}

function fillTimeZones() {
  const own = document.createElement("option");
  own.value = "";
  own.textContent = `This computer's (${browserTimeZone().replaceAll("_", " ")})`;
  timeZone.append(own);
  for (const zone of Intl.supportedValuesOf("timeZone")) {
    const option = document.createElement("option");
    option.value = zone;
    option.textContent = zone.replaceAll("_", " ");
    timeZone.append(option);
  }
}

useDevice.addEventListener("click", () => {
  useDevice.disabled = true;
  deviceError.hidden = true;
  navigator.geolocation.getCurrentPosition(
    async ({ coords }) => {
      await writeSettings({
        place: {
          latitude: coarsen(coords.latitude),
          longitude: coarsen(coords.longitude),
          source: "device",
          at: Date.now(),
        },
      });
      useDevice.disabled = false;
    },
    (error) => {
      deviceError.hidden = false;
      deviceError.textContent =
        error.code === error.PERMISSION_DENIED
          ? "Chrome isn't allowed this computer's location. On a Mac, allow Chrome under System Settings → Privacy & Security → Location Services, or type a place in below."
          : `Chrome couldn't find this computer's location (${error.message}). Type a place in below instead.`;
      useDevice.disabled = false;
    },
    { enableHighAccuracy: false, maximumAge: 15 * 60_000, timeout: 30_000 },
  );
});

typedPlace.addEventListener("submit", async (event) => {
  event.preventDefault();
  await writeSettings({
    place: {
      latitude: coarsen(latitude.valueAsNumber),
      longitude: coarsen(longitude.valueAsNumber),
      source: "typed",
      at: Date.now(),
    },
  });
});

timeZone.addEventListener("change", () => {
  void writeSettings({ timeZone: timeZone.value });
});

fillTimeZones();
readSettings().then(render);
onSettingsChanged(render);
// Keeps the reading and "found … ago" current while the page is open.
setInterval(() => readSettings().then(render), 30_000);
