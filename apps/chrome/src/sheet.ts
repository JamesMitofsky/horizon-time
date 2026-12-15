/**
 * The event sheet, over Calendar: Horizon Time first, as the iOS app's
 * `NewEventSheet` is. Each end is a date and a reading on it, with the clock
 * it comes to beneath; changing the date keeps the reading. Where the sun
 * doesn't cross the horizon on a date, that end is a clock time. It makes
 * timed events only, as the grid it's opened from shows no others.
 *
 * It saves through the service worker, which alone reaches Calendar's API
 * (`calendar.ts`). A build that can't reach it opens Calendar's own editor,
 * filled in with the times worked out here, and offers no ties, since
 * nothing could keep them.
 *
 * It's drawn in a shadow root on a host outside Calendar's tree, so none of
 * Calendar's styles reach in and Calendar's rendering never removes it. No
 * copy beyond the fields' names and the controls (see AGENTS.md).
 */
import { parseCalendarDate, type HorizonCoordinates } from "@horizon-time/core";
import { SUN_TETHERS } from "@horizon-time/core/sun-tether";
import type {
  CalendarReply,
  CalendarRequest,
  EventFields,
  EventView,
  Scope,
  Target,
} from "./calendar.ts";
import {
  editorUrl,
  endAt,
  hasReadings,
  LABEL_ORDER,
  resolveEnd,
  ties,
  type End,
} from "./sheet-model.ts";
import { selected } from "./dom.ts";
import { REPEATS, type Repeat } from "./tethers.ts";
import SHEET_CSS from "./sheet.css";

export type SheetInit =
  | { kind: "new"; start: number; end: number }
  | { kind: "edit"; event: EventView };

export interface SheetContext {
  place: HorizonCoordinates;
  timeZone: string;
  /** Whether saving goes through Calendar's API. */
  api: boolean;
  /** Called after a save or a deletion, to let the page catch up. */
  onSaved?: () => void;
}

const HOST_ID = "horizon-time-sheet";

/** A request without its type, which `ask` adds. */
type Ask = CalendarRequest extends infer R
  ? R extends CalendarRequest
    ? Omit<R, "type">
    : never
  : never;

export const ask = (request: Ask) =>
  chrome.runtime.sendMessage({
    type: "calendar",
    ...request,
  } as CalendarRequest) as Promise<CalendarReply>;

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, unknown> = {},
  ...children: (Node | string)[]
) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

const dateValue = ({
  year,
  month,
  day,
}: {
  year: number;
  month: number;
  day: number;
}) =>
  `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

/* A date input's value: `YYYY-MM-DD`, or empty while it's cleared. */
const parseDateValue = parseCalendarDate;

/** How a clock time reads beneath a reading: `Tue, Dec 8, 9:15 AM`. */
function clockLine(instant: number, timeZone: string) {
  return new Intl.DateTimeFormat(undefined, {
    timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(instant);
}

/** One end's fields, which keep their instant until the person changes
    them, so an event opened and saved unchanged keeps its seconds. */
class EndRow {
  readonly row: HTMLElement;
  private date = el("input", { type: "date", className: "date" });
  private hours = el("input", {
    type: "number",
    min: "0",
    max: "23",
    className: "num",
  });
  private minutes = el("input", {
    type: "number",
    min: "0",
    max: "59",
    className: "num",
  });
  private label = el("select", { className: "label" });
  private clock = el("p", { className: "clock" });
  instant: number;
  private end: End;

  private readonly context: SheetContext;
  private readonly onInput: (row: EndRow) => void;

  constructor(
    name: string,
    instant: number,
    context: SheetContext,
    onInput: (row: EndRow) => void,
  ) {
    this.context = context;
    this.onInput = onInput;
    this.instant = instant;
    this.end = endAt(instant, context.place, context.timeZone);
    for (const value of LABEL_ORDER)
      this.label.append(el("option", { value, textContent: value }));
    this.row = el(
      "div",
      { className: "end" },
      el("span", { className: "name", textContent: name }),
      el(
        "div",
        { className: "fields" },
        this.date,
        el(
          "span",
          { className: "time" },
          this.hours,
          ":",
          this.minutes,
          this.label,
        ),
      ),
      this.clock,
    );
    for (const input of [this.date, this.hours, this.minutes, this.label])
      input.addEventListener("input", () => this.read());
    this.show();
  }

  /** Fills the fields in from `instant`. */
  set(instant: number) {
    this.instant = instant;
    this.end = endAt(instant, this.context.place, this.context.timeZone);
    this.show();
  }

  get valid() {
    return !this.row.classList.contains("invalid");
  }

  private show() {
    const { end } = this;
    this.date.value = dateValue(end.date);
    this.hours.value = String(end.hours);
    this.minutes.value = String(end.minutes).padStart(2, "0");
    this.label.hidden = end.kind === "clock";
    this.row.classList.toggle("clock-only", end.kind === "clock");
    if (end.kind === "horizon") this.label.value = end.label;
    this.row.classList.remove("invalid");
    this.clock.textContent = clockLine(this.instant, this.context.timeZone);
  }

  /** Reads the fields into an instant, keeping the reading where only the
      date changed: the reading is what's being entered. */
  private read() {
    const date = parseDateValue(this.date.value);
    const hours = Number(this.hours.value);
    const minutes = Number(this.minutes.value);
    const { place, timeZone } = this.context;
    if (
      !date ||
      !Number.isInteger(hours) ||
      !Number.isInteger(minutes) ||
      hours < 0 ||
      minutes < 0 ||
      minutes > 59
    )
      return this.invalid();
    const end: End = hasReadings(date, place, timeZone)
      ? {
          kind: "horizon",
          date,
          label: selected(this.label, LABEL_ORDER),
          hours,
          minutes,
        }
      : { kind: "clock", date, hours, minutes };
    const found = resolveEnd(end, place, timeZone, this.instant);
    if ("miss" in found) return this.invalid();
    this.end = end;
    this.instant = found.instant;
    this.row.classList.remove("invalid");
    this.label.hidden = end.kind === "clock";
    this.row.classList.toggle("clock-only", end.kind === "clock");
    this.clock.textContent = clockLine(found.instant, timeZone);
    this.onInput(this);
  }

  private invalid() {
    this.row.classList.add("invalid");
    this.onInput(this);
  }
}

let open: { close: () => void } | null = null;

/** Opens the sheet, for a new event or one of Calendar's. */
export function openSheet(init: SheetInit, context: SheetContext) {
  open?.close();
  const host = el("div", { id: HOST_ID });
  const root = host.attachShadow({ mode: "open" });
  const style = el("style", { textContent: SHEET_CSS });
  const event = init.kind === "edit" ? init.event : null;

  const title = el("input", {
    type: "text",
    className: "title",
    value: event?.summary ?? "",
    placeholder: "Title",
  });
  let duration =
    init.kind === "new" ? init.end - init.start : event!.end - event!.start;
  const startRow: EndRow = new EndRow(
    "Starts",
    init.kind === "new" ? init.start : event!.start,
    context,
    () => {
      // Moving the start moves the end with it, as Calendar's editor does.
      if (startRow.valid) endRow.set(startRow.instant + duration);
      refreshTies();
      check();
    },
  );
  const endRow: EndRow = new EndRow(
    "Ends",
    init.kind === "new" ? init.end : event!.end,
    context,
    () => {
      if (endRow.valid) duration = endRow.instant - startRow.instant;
      check();
    },
  );

  const tie = el("select", { className: "tie" });
  const initialTie = event
    ? (event.tether ?? "clock")
    : context.api
      ? "reading"
      : "clock";
  function refreshTies() {
    const chosen = tie.value || initialTie;
    tie.replaceChildren(
      ...ties(startRow.instant, context.place).map(({ value, name }) =>
        el("option", { value, textContent: name }),
      ),
    );
    tie.value = [...tie.options].some((o) => o.value === chosen)
      ? chosen
      : "clock";
  }
  refreshTies();

  const repeat = el("select", { className: "repeat" });
  const repeats: [Repeat, string][] = [
    ["never", "Never"],
    ["daily", "Daily"],
    ["weekdays", "Weekdays"],
    ["weekly", "Weekly"],
  ];
  if (event?.repeat === "custom") repeats.push(["custom", "Custom"]);
  const REPEAT_CHOICES = repeats.map(([value]) => value);
  for (const [value, name] of repeats)
    repeat.append(el("option", { value, textContent: name }));
  repeat.value = event?.repeat ?? "never";

  const error = el("p", { className: "error", hidden: true });
  const save = el("button", {
    type: "button",
    className: "primary",
    textContent: "Save",
  });
  const cancel = el("button", { type: "button", textContent: "Cancel" });
  const remove = el("button", {
    type: "button",
    className: "danger",
    textContent: "Delete",
    hidden: !event || !context.api,
  });
  // For a repeat: which part a change or deletion is for.
  const thisOne = el("button", { type: "button", textContent: "This event" });
  const following = el("button", {
    type: "button",
    textContent: "This and following",
  });
  const scope = el(
    "div",
    { className: "scope", hidden: true },
    thisOne,
    following,
  );
  const actions = el(
    "div",
    { className: "actions" },
    remove,
    el("span", { className: "spacer" }),
    cancel,
    save,
  );

  const field = (name: string, control: HTMLElement) =>
    el(
      "label",
      { className: "field" },
      el("span", { className: "name", textContent: name }),
      control,
    );
  const tieField = field("Tied to", tie);
  // Nothing could keep a tie without the API, so it isn't offered.
  tieField.hidden = !context.api;

  const sheet = el(
    "div",
    { className: "sheet" },
    title,
    startRow.row,
    endRow.row,
    tieField,
    field("Repeats", repeat),
    error,
    scope,
    actions,
  );
  sheet.setAttribute("role", "dialog");
  const backdrop = el("div", { className: "backdrop" });
  root.append(style, backdrop, sheet);
  document.body.append(host);
  title.focus();

  function check() {
    save.disabled =
      !startRow.valid || !endRow.valid || endRow.instant <= startRow.instant;
  }
  check();

  const close = () => {
    host.remove();
    document.removeEventListener("keydown", onKey, true);
    if (open?.close === close) open = null;
  };
  open = { close };
  function onKey(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
    }
  }
  document.addEventListener("keydown", onKey, true);
  backdrop.addEventListener("click", close);
  cancel.addEventListener("click", close);

  const fields = (): EventFields => ({
    summary: title.value,
    start: startRow.instant,
    end: endRow.instant,
    timeZone: context.timeZone,
    repeat: selected(repeat, REPEAT_CHOICES),
    tether: tie.value === "clock" ? null : selected(tie, SUN_TETHERS),
  });
  const target: Target = event
    ? { kind: "event", calendarId: event.calendarId, eventId: event.id }
    : { kind: "new" };

  /** Where an occurrence of a repeat is changed, asks which part for, and
      resolves with the answer; otherwise with `following`, the whole. */
  function askScope(onlyFollowing: boolean): Promise<Scope | null> {
    if (!event?.seriesId || event.isFirst) return Promise.resolve("following");
    actions.hidden = true;
    scope.hidden = false;
    thisOne.hidden = onlyFollowing;
    return new Promise((resolve) => {
      const done = (answer: Scope | null) => {
        scope.hidden = true;
        actions.hidden = false;
        resolve(answer);
      };
      thisOne.onclick = () => done("event");
      following.onclick = () => done("following");
    });
  }

  async function run(request: Ask) {
    save.disabled = remove.disabled = true;
    error.hidden = true;
    let reply = await ask(request);
    // Not yet let in, or let in and since revoked: ask the person, then try
    // again once.
    if (!reply.ok && reply.status === 401) {
      const connected = await ask({ op: "connect" });
      if (connected.ok && "connected" in connected && connected.connected)
        reply = await ask(request);
    }
    if (reply.ok) {
      close();
      context.onSaved?.();
      return;
    }
    error.textContent = reply.error;
    error.hidden = false;
    save.disabled = remove.disabled = false;
    check();
  }

  save.addEventListener("click", async () => {
    const chosen = fields();
    if (!context.api) {
      // Calendar's own editor takes it from here.
      const base = location.href.replace(/\/r(\/.*)?$/, "/r/eventedit");
      location.assign(
        editorUrl(
          base.includes("/r/eventedit")
            ? base
            : `${location.origin}/calendar/r/eventedit`,
          {
            summary: chosen.summary,
            start: chosen.start,
            end: chosen.end,
            timeZone: chosen.timeZone,
            rule:
              chosen.repeat === "custom"
                ? null
                : REPEATS[chosen.repeat as keyof typeof REPEATS],
          },
        ),
      );
      close();
      return;
    }
    // A change to the repeat or the tie is only from this occurrence on.
    const onlyFollowing =
      chosen.repeat !== event?.repeat ||
      chosen.tether !== (event?.tether ?? null);
    const part = await askScope(onlyFollowing);
    if (part) await run({ op: "save", target, fields: chosen, scope: part });
  });
  remove.addEventListener("click", async () => {
    const part = await askScope(false);
    if (part) await run({ op: "delete", target, scope: part });
  });

  return { close, root };
}

export const closeSheet = () => open?.close();
