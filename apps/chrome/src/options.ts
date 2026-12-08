/**
 * The options page: where Horizon Time is read for, and which zone Google
 * Calendar keeps its hours in. Their headings and controls, no other copy
 * (see AGENTS.md).
 *
 * Locate asks for the device's place itself, which an extension page can do
 * with the `geolocation` permission and no prompt of its own, and shows the
 * browser's error when it can't; the service worker asks again every
 * `REFRESH_MINUTES`, which the subtitle under Place says.
 *
 * The zone menu's first entry, the browser's own zone, stands for following
 * the browser (an empty setting), so it keeps up if the computer's zone
 * changes; the same zone further down pins it.
 */
import { horizonFlipside, horizonTime } from "@horizon-time/core";
import {
  coarsen,
  onSettingsChanged,
  REFRESH_MINUTES,
  readSettings,
  writeSettings,
  type Settings,
} from "./settings.ts";
import { browserTimeZone } from "./zoned.ts";

const $ = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;

const reading = $<HTMLParagraphElement>("reading");
const useDevice = $<HTMLButtonElement>("use-device");
const deviceError = $<HTMLParagraphElement>("device-error");
const refreshInterval = $<HTMLParagraphElement>("refresh-interval");
const timeZone = $<HTMLSelectElement>("time-zone");

function render({ place, timeZone: zone }: Settings) {
  reading.hidden = !place;
  if (place) {
    const now = new Date();
    const time = horizonTime(now, place);
    const flipside = horizonFlipside(now, place);
    reading.textContent = time
      ? `${time.display} ${time.label}` +
        (flipside ? ` (${flipside.display} ${flipside.label})` : "")
      : "—";
  }
  timeZone.value = zone;
}

/** "Updates every hour", or every so many hours or minutes. */
function describeInterval(minutes: number) {
  const hours = minutes / 60;
  const every =
    hours === 1
      ? "hour"
      : Number.isInteger(hours)
        ? `${hours} hours`
        : `${minutes} minutes`;
  return `Updates every ${every}.`;
}

function fillTimeZones() {
  const zones = ["", ...Intl.supportedValuesOf("timeZone")];
  for (const zone of zones) {
    const option = document.createElement("option");
    option.value = zone;
    option.textContent = (zone || browserTimeZone()).replaceAll("_", " ");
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
          at: Date.now(),
        },
      });
      useDevice.disabled = false;
    },
    (error) => {
      deviceError.hidden = false;
      deviceError.textContent = error.message;
      useDevice.disabled = false;
    },
    { enableHighAccuracy: false, maximumAge: 15 * 60_000, timeout: 30_000 },
  );
});

timeZone.addEventListener("change", () => {
  void writeSettings({ timeZone: timeZone.value });
});

refreshInterval.textContent = describeInterval(REFRESH_MINUTES);
fillTimeZones();
readSettings().then(render);
onSettingsChanged(render);
// Keeps the reading current while the page is open.
setInterval(() => readSettings().then(render), 30_000);
