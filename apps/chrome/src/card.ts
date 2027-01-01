/**
 * A card beside Calendar's event popover: the event's start and end as
 * Horizon Time, each reading with its flipside beneath, and the control that
 * opens the event sheet on it. Calendar's popover already says the clock.
 *
 * Which event the popover is for is taken from the chip last clicked in the
 * grid (`event-ids.ts`), and its times from Calendar's API, exactly, never
 * from where the chip is drawn: a reading a minute out is worse than none.
 * So there's no card in a build that can't reach the API, and until the
 * person has connected it, the card is only the control that does.
 *
 * Calendar's popover is found as the `[role="dialog"]` that appears after
 * the click; the card sits under it, or over it where there's no room, in a
 * shadow root outside Calendar's tree, and goes when the popover does.
 */
import {
  horizonFlipside,
  horizonTime,
  type HorizonCoordinates,
} from "@horizon-time/core";
import type { EventView } from "./calendar.ts";
import { decodeEventId } from "./event-ids.ts";
import { ask } from "./sheet.ts";

const HOST_ID = "horizon-time-card";
/** How long after a click on a chip a popover is taken as its. */
const CLICK_WINDOW_MS = 3000;
const GAP = 8;

const CSS = `
:host { all: initial; position: fixed; z-index: 2147482000;
  font-family: "Plantin MT Pro", plantin, Palatino, "Palatino Linotype", serif;
  font-weight: 300; color-scheme: light dark; }
.card { display: grid; grid-template-columns: auto auto; gap: 0.25rem 1.25rem;
  align-items: start; padding: 0.75rem 1rem; border-radius: 10px;
  background: Canvas; color: CanvasText; font-size: 13px; line-height: 1.35;
  box-shadow: 0 6px 24px rgb(0 0 0 / 0.25); font-variant-numeric: tabular-nums; }
.reading { font-weight: 400; color: #118080; }
.flipside { font-size: 12px; opacity: 0.7; }
button { grid-column: 1 / -1; justify-self: start; font: inherit; cursor: pointer;
  margin-top: 0.375rem; padding: 0.25rem 0.75rem; border-radius: 6px;
  border: 1px solid #118080; background: #118080; color: #ffffff;
  font-family: "Gitan Latin", gitan-latin, system-ui, -apple-system, sans-serif;
  font-weight: 500; }
@media (prefers-color-scheme: dark) { .reading { color: #5fb3b3; } }
[hidden] { display: none !important; }
`;

let clicked: { raw: string; at: number } | null = null;
let shown: { dialog: Element; host: HTMLElement; raw: string } | null = null;
let loading: string | null = null;

/** Remembers the chip a click lands on, for the popover it opens. */
export function noteClick(target: EventTarget | null, main: Element | null) {
  const chip =
    target instanceof Element ? target.closest("[data-eventid]") : null;
  if (chip && main?.contains(chip))
    clicked = { raw: chip.getAttribute("data-eventid")!, at: Date.now() };
}

/** Calendar's popover or quick editor, where one is open: the last dialog
    not the extension's own. */
export const calendarDialog = () =>
  [...document.querySelectorAll('[role="dialog"]')]
    .filter((d) => !d.closest("#horizon-time-sheet, #" + HOST_ID))
    .filter((d) => (d as HTMLElement).getBoundingClientRect().height > 0)
    .at(-1) ?? null;

function remove() {
  shown?.host.remove();
  shown = null;
}

function place(host: HTMLElement, dialog: Element) {
  const box = dialog.getBoundingClientRect();
  const height = host.getBoundingClientRect().height;
  const below = box.bottom + GAP + height <= window.innerHeight;
  host.style.left = `${Math.max(GAP, box.left)}px`;
  host.style.top = `${below ? box.bottom + GAP : Math.max(GAP, box.top - GAP - height)}px`;
}

function readingLines(instant: number, coordinates: HorizonCoordinates) {
  const at = new Date(instant);
  const reading = horizonTime(at, coordinates);
  const flipside = horizonFlipside(at, coordinates);
  const div = document.createElement("div");
  const primary = document.createElement("div");
  primary.className = "reading";
  primary.textContent = reading ? `${reading.display} ${reading.label}` : "—";
  const secondary = document.createElement("div");
  secondary.className = "flipside";
  secondary.textContent = flipside
    ? `${flipside.display} ${flipside.label}`
    : "";
  div.append(primary, secondary);
  return div;
}

/**
 * Brings the card in step with the page: shows it for a popover opened by a
 * click on a chip, keeps it beside the popover, and takes it away with it.
 */
export async function syncCard(
  coordinates: HorizonCoordinates | null,
  api: { available: boolean; connected: boolean },
  onEdit: (event: EventView) => void,
  onConnected: () => void,
) {
  const dialog = calendarDialog();
  if (!dialog || !coordinates || !api.available) {
    if (shown && (!dialog || dialog !== shown.dialog)) remove();
    return;
  }
  if (shown?.dialog === dialog) {
    place(shown.host, dialog);
    return;
  }
  remove();
  if (!clicked || Date.now() - clicked.at > CLICK_WINDOW_MS) return;
  const { raw } = clicked;
  if (loading === raw) return;

  const host = document.createElement("div");
  host.id = HOST_ID;
  const root = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = CSS;
  const card = document.createElement("div");
  card.className = "card";
  root.append(style, card);
  const button = document.createElement("button");
  button.type = "button";

  if (!api.connected) {
    button.textContent = "Connect";
    button.addEventListener("click", async () => {
      const reply = await ask({ op: "connect" });
      if (reply.ok && "connected" in reply && reply.connected) {
        remove();
        clicked = { raw, at: Date.now() };
        onConnected();
      }
    });
    card.append(button);
  } else {
    loading = raw;
    const { calendarId, eventId } = decodeEventId(raw);
    const reply = await ask({ op: "get", calendarId, eventId });
    loading = null;
    // The popover may have gone, or another opened, while the event loaded.
    if (calendarDialog() !== dialog || !reply.ok || !("event" in reply)) return;
    const { event } = reply;
    if (event.allDay) return;
    card.append(
      readingLines(event.start, coordinates),
      readingLines(event.end, coordinates),
    );
    button.textContent = "Edit";
    button.addEventListener("click", () => {
      remove();
      onEdit(event);
    });
    card.append(button);
  }
  document.body.append(host);
  place(host, dialog);
  shown = { dialog, host, raw };
}

export const removeCard = remove;
