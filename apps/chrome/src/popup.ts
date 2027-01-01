/**
 * The toolbar button's popup: the reading now with its flipside beneath, as
 * the widgets show them, the clock under both, and the controls to set a
 * place or open the options page. No other copy (see AGENTS.md).
 */
import { horizonFlipside, horizonTime } from "@horizon-time/core";
import { onSettingsChanged, readSettings, type Settings } from "./settings.ts";
import { byId } from "./dom.ts";
import { browserTimeZone, clockTime, isValidTimeZone } from "./zoned.ts";

const reading = byId("reading", HTMLElement);
const flipside = byId("flipside", HTMLElement);
const clock = byId("clock", HTMLElement);
const setPlace = byId("set-place", HTMLButtonElement);

let timer: ReturnType<typeof setTimeout> | undefined;

function render({ place, timeZone }: Settings) {
  clearTimeout(timer);
  const now = new Date();
  const zone =
    timeZone && isValidTimeZone(timeZone) ? timeZone : browserTimeZone();
  const time = place && horizonTime(now, place);
  const other = place && horizonFlipside(now, place);
  setPlace.hidden = place !== null;
  reading.textContent = time ? `${time.display} ${time.label}` : "";
  flipside.textContent = other ? `${other.display} ${other.label}` : "";
  clock.textContent = place ? clockTime(now.getTime(), zone) : "";
  // Again when either reading next changes, or the clock's minute turns.
  const next = Math.min(
    time ? time.changesAt.getTime() : Infinity,
    other ? other.changesAt.getTime() : Infinity,
    Math.ceil((now.getTime() + 1) / 60_000) * 60_000,
  );
  timer = setTimeout(
    () => void readSettings().then(render),
    Math.max(250, next - now.getTime()),
  );
}

const openOptions = () => {
  void chrome.runtime.openOptionsPage();
  window.close();
};
setPlace.addEventListener("click", openOptions);
byId("settings", HTMLElement).addEventListener("click", openOptions);
readSettings().then(render);
onSettingsChanged(render);
