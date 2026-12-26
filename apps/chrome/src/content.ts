/**
 * Horizon Time as Google Calendar's hours: in the day and week views, the
 * column of hours left of the grid reads Horizon Time, each line with its
 * clock time beneath in smaller type, as the iOS calendar's gutter does
 * (`GutterLabel` there). Calendar's own hour labels are covered, not
 * removed: the column is drawn over them on Calendar's own background.
 *
 * Calendar's markup is undocumented and its class names are generated, so
 * this leans on as little of it as it can, and on nothing it can't check:
 *
 * - `[role="main"]`, the view, and inside it the day columns, the
 *   `[role="gridcell"]`s with a `data-datekey` naming their date. The timed
 *   grid's columns are each a whole day of hours tall, which tells them apart
 *   from the all-day row's and the month view's, which carry the same marks.
 * - The nearest ancestor of a column that scrolls, which is the part of the
 *   grid in view. Calendar's hour labels are whatever lies in it left of the
 *   first column, which is what the column covers.
 *
 * Where Calendar's labels are narrower than the column's two-line labels
 * need, room is made by padding the outermost element holding the grid, and
 * kept only if the day columns then moved over by exactly the extra width,
 * their headers moved with them, and nothing spilled out to the right.
 * Where padding can't make room, nothing is changed and nothing is drawn.
 *
 * The column is drawn outside Calendar's tree, fixed to the viewport over
 * the grid in view, so Calendar's own rendering never removes or moves it,
 * and it follows the grid's scrolling as it happens. It covers only the
 * timed grid's height, leaving the corner above it, where Calendar keeps the
 * all-day row's controls, as it was.
 */
import type { CalendarDate } from "@horizon-time/core";
import {
  ABBREVIATIONS,
  decodeDateKey,
  gutterDay,
  MINIMUM_SPACING,
  shownLines,
  type GutterLine,
} from "./gutter.ts";
import { snapToSun } from "@horizon-time/core/sun-tether";
import type { EventView } from "./calendar.ts";
import { calendarDialog, noteClick, removeCard, syncCard } from "./card.ts";
import { findClockText, resolveHours } from "./chip-times.ts";
import { columnDay, readout, TINTS } from "./columns.ts";
import { ask, closeSheet, openSheet } from "./sheet.ts";
import { calendarOffsetMinutes, findNowLine, lineAgrees } from "./now-line.ts";
import {
  DEFAULT_SETTINGS,
  onSettingsChanged,
  readCalendarClock,
  readSettings,
  writeCalendarClock,
  type Message,
  type Settings,
} from "./settings.ts";
import {
  browserTimeZone,
  clockTime,
  instantAt,
  isValidTimeZone,
  sameDate,
  wallClock,
} from "./zoned.ts";

/** The least width the column takes, for `10:00 PR` over `10:52 PM`. */
const WIDTH = 64;
/** Columns any shorter an hour can't be a day of Calendar's hours. */
const LEAST_HOUR_HEIGHT = 12;
/** How far apart two edges can be and still count as the same, in pixels. */
const SLACK = 1;
const ROOT_ID = "horizon-time-gutter";
const SKY_ID = "horizon-time-sky";
const POINTER_ID = "horizon-time-pointer";
const CHIPS_ID = "horizon-time-chips";
/** How far the pointer's reading sits inside its day column's right edge,
    and from the edge of the window it's kept inside, in pixels. */
const POINTER_INSET = 4;
const EDGE_GAP = 8;
/** How often Calendar's now line is read again, as it moves a minute at a
    time and reading it walks every element in the columns. */
const CLOCK_CHECK_MS = 30_000;

/** A day column of the timed grid, with the date Calendar keys it by. */
interface DayColumn {
  el: HTMLElement;
  date: CalendarDate;
}

interface Grid {
  main: HTMLElement;
  /** The timed grid's day columns, left to right: never none, since a grid
      is only found by its columns. */
  columns: [DayColumn, ...DayColumn[]];
  /** The part of the grid that scrolls, or the view where nothing does. */
  scroller: HTMLElement;
  hourHeight: number;
}

function findGrid(): Grid | null {
  const main = document.querySelector<HTMLElement>('[role="main"]');
  if (!main) return null;
  const cells = [
    ...main.querySelectorAll<HTMLElement>('[role="gridcell"][data-datekey]'),
  ].flatMap((el) => {
    const date = decodeDateKey(el.getAttribute("data-datekey"));
    return date ? [{ el, date, rect: el.getBoundingClientRect() }] : [];
  });
  const tallest = cells.reduce<(typeof cells)[number] | null>(
    (a, b) => (a && a.rect.height >= b.rect.height ? a : b),
    null,
  );
  if (!tallest) return null;
  const { height, top } = tallest.rect;
  if (height < 24 * LEAST_HOUR_HEIGHT) return null;
  const [first, ...rest] = cells
    .filter(
      ({ rect }) =>
        Math.abs(rect.height - height) <= SLACK &&
        Math.abs(rect.top - top) <= SLACK,
    )
    .sort((a, b) => a.rect.left - b.rect.left)
    .map(({ el, date }) => ({ el, date }));
  // The tallest cell passes its own filter, so there's always a first.
  if (!first) return null;

  return {
    main,
    columns: [first, ...rest],
    scroller: scrollingAncestor(tallest.el, main) ?? main,
    hourHeight: height / 24,
  };
}

function scrollingAncestor(from: HTMLElement, stop: HTMLElement) {
  for (let el = from.parentElement; el; el = el.parentElement) {
    if (/(auto|scroll|overlay)/.test(getComputedStyle(el).overflowY)) return el;
    if (el === stop) return null;
  }
  return null;
}

/** How wide Calendar's hours are: the grid in view, left of its first day. */
function hoursWidth(grid: Grid) {
  const scroller = grid.scroller.getBoundingClientRect();
  return (
    grid.columns[0].el.getBoundingClientRect().left -
    (scroller.left + grid.scroller.clientLeft)
  );
}

// MARK: Lifetime

/** Whether this script's extension is still there. Chrome leaves a content
    script running in an open tab when its extension is reloaded, updated
    or turned off, but cuts it off from the extension: `chrome.runtime`
    loses its id and then disappears, and every message or storage call
    throws. */
const extensionAlive = () => globalThis.chrome?.runtime?.id !== undefined;

/** Ends every listener this script adds to Calendar's page. */
const life = new AbortController();
let ticking: ReturnType<typeof setInterval> | undefined;

/** Once cut off, this script takes down all it drew and stops listening,
    so Calendar is left as it was, not with a gutter that can no longer
    save, until the tab is reloaded and the extension's script runs again. */
function retire() {
  if (life.signal.aborted) return;
  life.abort();
  mutations.disconnect();
  resizes.disconnect();
  clearInterval(ticking);
  closeSheet();
  removeCard();
  draft?.el.remove();
  draft = null;
  pointerAt = null;
  if (view)
    for (const layer of [view.root, view.sky, view.chips, view.pointer])
      layer.remove();
  view = null;
  grid = null;
  givePaddingBack();
}

// MARK: Room

/** The element padded to make room, by how much, and its padding before. */
let padding: {
  holder: HTMLElement;
  before: number;
  extra: number;
  inline: { value: string; priority: string };
} | null = null;

function givePaddingBack() {
  if (!padding) return;
  const { holder, inline } = padding;
  if (inline.value)
    holder.style.setProperty("padding-left", inline.value, inline.priority);
  else holder.style.removeProperty("padding-left");
  padding = null;
}

/** Whether padding is still where it was made, as Calendar may have redrawn
    the holder, replaced it, or reset its style since. */
const paddingHolds = (grid: Grid) =>
  padding !== null &&
  padding.holder.isConnected &&
  padding.holder.contains(grid.columns[0].el) &&
  Math.abs(
    parseFloat(getComputedStyle(padding.holder).paddingLeft) -
      (padding.before + padding.extra),
  ) <= SLACK;

/**
 * Makes sure the column has room over Calendar's hours, padding the
 * outermost element holding the grid where they're too narrow: from the view
 * down to the column's parent, the first that moves the first column right by
 * the extra width, the column headers by as much, and keeps the last column
 * ending where the view does.
 */
function makeRoom(grid: Grid): boolean {
  if (padding ? paddingHolds(grid) : hoursWidth(grid) >= WIDTH - SLACK)
    return true;
  givePaddingBack();
  const extra = Math.ceil(WIDTH - hoursWidth(grid));
  if (extra <= 0) return true;

  const first = grid.columns[0].el;
  const last = (grid.columns.at(-1) ?? grid.columns[0]).el;
  const header = grid.main.querySelector<HTMLElement>('[role="columnheader"]');
  const chain: HTMLElement[] = [];
  for (let el = first.parentElement; el; el = el.parentElement) {
    chain.unshift(el);
    if (el === grid.main) break;
  }

  for (const holder of chain) {
    const before = first.getBoundingClientRect().left;
    const headerBefore = header?.getBoundingClientRect().left;
    const inline = {
      value: holder.style.getPropertyValue("padding-left"),
      priority: holder.style.getPropertyPriority("padding-left"),
    };
    const existing = parseFloat(getComputedStyle(holder).paddingLeft) || 0;
    holder.style.setProperty(
      "padding-left",
      `${existing + extra}px`,
      "important",
    );
    padding = { holder, before: existing, extra, inline };

    const moved = first.getBoundingClientRect().left - before;
    const headerMoved =
      header && headerBefore !== undefined
        ? header.getBoundingClientRect().left - headerBefore
        : moved;
    const mainRight = grid.main.getBoundingClientRect().right;
    if (
      Math.abs(moved - extra) <= SLACK &&
      Math.abs(headerMoved - moved) <= SLACK &&
      last.getBoundingClientRect().right <= mainRight + SLACK
    )
      return true;
    givePaddingBack();
  }
  return false;
}

// MARK: Drawing

interface View {
  root: HTMLElement;
  lines: HTMLElement;
  setPlace: HTMLButtonElement;
  /** Shown where Calendar's clock disagrees with the zone assumed. */
  setZone: HTMLButtonElement;
  /** The reading where the pointer is over the grid, beside the pointer. */
  pointer: HTMLElement;
  /** Each day's light and crossings, over the columns. */
  sky: HTMLElement;
  skyDays: HTMLElement;
  /** Each event chip's times in Horizon Time, over Calendar's clock times. */
  chips: HTMLElement;
  chipLabels: HTMLElement;
}

let view: View | null = null;

function promptButton(className: string, text: string) {
  const button = document.createElement("button");
  button.className = className;
  button.textContent = text;
  button.addEventListener("click", () =>
    chrome.runtime.sendMessage({ type: "open-options" } satisfies Message),
  );
  return button;
}

function ensureView(): View {
  if (
    view?.root.isConnected &&
    view.sky.isConnected &&
    view.chips.isConnected &&
    view.pointer.isConnected
  )
    return view;
  view?.root.remove();
  view?.sky.remove();
  view?.chips.remove();
  view?.pointer.remove();
  const root = document.createElement("div");
  root.id = ROOT_ID;
  const lines = document.createElement("div");
  lines.className = "htz-lines";
  const setPlace = promptButton("htz-set-place", "Set place");
  const setZone = promptButton("htz-set-zone", "Time zone");
  const pointer = document.createElement("div");
  pointer.id = POINTER_ID;
  pointer.hidden = true;
  root.append(lines, setPlace, setZone);
  const sky = document.createElement("div");
  sky.id = SKY_ID;
  const skyDays = document.createElement("div");
  skyDays.className = "htz-days";
  sky.append(skyDays);
  const chips = document.createElement("div");
  chips.id = CHIPS_ID;
  const chipLabels = document.createElement("div");
  chipLabels.className = "htz-labels";
  chips.append(chipLabels);
  // The sky first, so the gutter is drawn over it where they meet, then the
  // chips' times, and the pointer's reading over all of them.
  document.body.append(sky, root, chips, pointer);
  view = {
    root,
    lines,
    setPlace,
    setZone,
    pointer,
    sky,
    skyDays,
    chips,
    chipLabels,
  };
  // Fresh layers, so whatever was last drawn must be drawn again.
  drawnKey = chipsKey = pointerKey = "";
  return view;
}

let settings: Settings = DEFAULT_SETTINGS;
let grid: Grid | null = null;
/** The column the gutter reads, and the day it's drawn for. */
let column: HTMLElement | null = null;
let drawnKey = "";
/** Whether Calendar's clock agrees with the zone assumed: null until read,
    and where there's no now line to read. */
let clockAgrees: boolean | null = null;
let clockCheckedAt = 0;
let clockCheckedKey = "";
/** The day columns as last drawn, with their dates, for the pointer. */
let dated: { el: HTMLElement; date: CalendarDate }[] = [];
let dark = false;
/** Calendar's view changes size without the window doing so when its side
    panel opens or closes. */
const resizes = new ResizeObserver(() => queueSync());
/** Calendar's page changing under the grid, watched from `start`. */
const mutations = new MutationObserver((records) => {
  // Its own drawing is no reason to look again.
  if (
    records.every(
      (r) =>
        view?.root.contains(r.target) ||
        view?.sky.contains(r.target) ||
        view?.chips.contains(r.target) ||
        view?.pointer.contains(r.target) ||
        (r.target instanceof Element &&
          r.target.closest("#horizon-time-sheet, #horizon-time-card")),
    )
  )
    return;
  queueSync();
});
let watched: HTMLElement | null = null;

const timeZone = () =>
  settings.timeZone && isValidTimeZone(settings.timeZone)
    ? settings.timeZone
    : browserTimeZone();

/** Finds the grid again and redraws what changed, at most once a frame. */
let syncQueued = false;
function queueSync() {
  syncQueued = true;
  queueFrame();
}

/** The pointer's latest position, read at most once a frame. */
let pointerAt: { x: number; y: number; dragging: boolean } | null = null;
let pointerMoved = false;
function queuePointer(event: PointerEvent) {
  pointerAt = {
    x: event.clientX,
    y: event.clientY,
    dragging: (event.buttons & 1) !== 0,
  };
  pointerMoved = true;
  queueFrame();
}

function hidePointer() {
  pointerAt = null;
  if (view) view.pointer.hidden = true;
}

/** One frame's work: the sync, then the pointer's tag, in one callback, so
    neither reads layout the other has just written in a frame of its own. */
let frameQueued = false;
function queueFrame() {
  if (frameQueued) return;
  frameQueued = true;
  requestAnimationFrame(() => {
    frameQueued = false;
    if (!extensionAlive()) return retire();
    const synced = syncQueued;
    if (syncQueued) {
      syncQueued = false;
      sync();
    }
    // A sync can move the grid under a still pointer.
    if (pointerAt && (pointerMoved || synced))
      showPointer(pointerAt.x, pointerAt.y, pointerAt.dragging);
    pointerMoved = false;
  });
}

function sync() {
  // The card beside Calendar's popover, in every view.
  void syncCard(settings.place, api, openEdit, () => void refreshApi());
  grid = findGrid();
  if (!grid || !makeRoom(grid)) {
    grid = null;
    givePaddingBack();
    if (view)
      view.root.hidden =
        view.sky.hidden =
        view.chips.hidden =
        view.pointer.hidden =
          true;
    return;
  }
  const v = ensureView();
  v.root.hidden = false;
  if (watched !== grid.main) {
    if (watched) resizes.unobserve(watched);
    resizes.observe((watched = grid.main));
  }

  // In a week, the gutter reads today where today is shown, else the first
  // day: the iOS calendar's week does the same.
  const zone = timeZone();
  const today = wallClock(Date.now(), zone).date;
  dated = grid.columns;
  const shownDay =
    grid.columns.find((d) => sameDate(d.date, today)) ?? grid.columns[0];
  column = shownDay.el;
  const { date } = shownDay;
  checkClock(grid, zone);
  dark = isDark(backgroundBehind(grid.columns[0].el));

  const { place } = settings;
  const disagrees = clockAgrees === false;
  // Keyed, so a sync that changes nothing draws nothing: syncs follow
  // Calendar's every change, and redrawing a button between a press and its
  // release would lose the click.
  const key = JSON.stringify([
    date,
    dated.map((d) => d.date),
    zone,
    place,
    grid.hourHeight,
    disagrees,
    dark,
  ]);
  if (key !== drawnKey) {
    drawnKey = key;
    v.setPlace.hidden = place !== null || disagrees;
    v.setZone.hidden = !disagrees;
    const shown = place !== null && !disagrees;
    drawLines(
      v,
      shown ? gutterDay(date, zone, place) : [],
      grid.hourHeight,
      zone,
    );
    drawSky(v, shown ? place : null, grid.hourHeight, zone);
  }
  // Unkeyed, as Calendar adds, moves and retimes chips without the view
  // changing, a draft's as it's dragged out among them. All reads, then all
  // writes: a drag syncs every frame.
  const writeChips = readChipTimes(
    v,
    place !== null && !disagrees ? place : null,
    zone,
  );
  const writePosition = readPosition(v);
  v.sky.hidden = v.chips.hidden = place === null || disagrees;
  writeChips();
  writePosition();
}

/**
 * Reads Calendar's now line, at most every `CLOCK_CHECK_MS` unless the view
 * or the zone has changed, and keeps what it says for the options page.
 */
function checkClock(grid: Grid, zone: string) {
  const key = JSON.stringify([
    grid.columns.map((c) => c.date),
    zone,
    grid.hourHeight,
  ]);
  const now = Date.now();
  if (key === clockCheckedKey && now - clockCheckedAt < CLOCK_CHECK_MS) return;
  clockCheckedKey = key;
  clockCheckedAt = now;
  const line = findNowLine(grid.columns.map((c) => c.el));
  const date = line && grid.columns.find((c) => c.el === line.column)?.date;
  if (!line || !date) {
    clockAgrees = null;
    return;
  }
  const hours = line.y / grid.hourHeight;
  const agrees = lineAgrees(date, hours, zone, now);
  const offsetMinutes = calendarOffsetMinutes(date, hours, now);
  if (agrees !== clockAgrees) drawnKey = "";
  clockAgrees = agrees;
  void readCalendarClock().then((last) => {
    if (last?.agrees !== agrees || last.offsetMinutes !== offsetMinutes)
      void writeCalendarClock({ offsetMinutes, agrees, at: now });
  });
}

/** Whether a CSS colour is dark enough to be a dark theme's background. */
function isDark(colour: string) {
  const match = /(\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?)/.exec(
    colour,
  );
  if (!match) return false;
  const r = Number(match[1]);
  const g = Number(match[2]);
  const b = Number(match[3]);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 128;
}

/** Each day's light, in bands the apps' timelines tint, and a rule at each
    of its own crossings. */
function drawSky(
  v: View,
  place: Settings["place"],
  hourHeight: number,
  zone: string,
) {
  v.skyDays.replaceChildren();
  v.skyDays.style.height = `${24 * hourHeight}px`;
  if (!place) return;
  const tints = TINTS[dark ? "dark" : "light"];
  // Darken over a light grid and lighten over a dark one, so Calendar's
  // events, lines and text, all further from the background than the tints,
  // show through unchanged.
  v.sky.style.mixBlendMode = dark ? "lighten" : "darken";
  v.sky.classList.toggle("htz-dark", dark);
  const y = (line: GutterLine) => line.hours * hourHeight;
  for (const { date } of dated) {
    const day = document.createElement("div");
    day.className = "htz-column";
    const { bands, crossings, lines } = columnDay(date, zone, place);
    for (const band of bands) {
      const el = document.createElement("div");
      el.className = `htz-band htz-${band.phase}`;
      el.style.top = `${band.from * hourHeight}px`;
      el.style.height = `${(band.to - band.from) * hourHeight}px`;
      el.style.backgroundColor = tints[band.phase];
      day.append(el);
    }
    // The grid's hours, in place of Calendar's (which content.css hides while
    // this is drawn): the marks the gutter would label on this day, so
    // today's fall on its labels.
    for (const line of shownLines(lines, y, MINIMUM_SPACING)) {
      if (line.crossing) continue;
      const el = document.createElement("div");
      el.className = "htz-hour-rule";
      el.style.top = `${y(line)}px`;
      day.append(el);
    }
    for (const crossing of crossings) {
      const el = document.createElement("div");
      el.className = `htz-crossing-rule htz-${crossing.kind}`;
      el.style.top = `${crossing.hours * hourHeight}px`;
      day.append(el);
    }
    v.skyDays.append(day);
  }
}

function drawLines(
  v: View,
  lines: GutterLine[],
  hourHeight: number,
  zone: string,
) {
  v.lines.replaceChildren();
  v.lines.style.height = `${24 * hourHeight}px`;
  const y = (line: GutterLine) => line.hours * hourHeight;
  for (const line of shownLines(lines, y, MINIMUM_SPACING)) {
    const el = document.createElement("div");
    el.className = line.crossing ? "htz-line htz-crossing" : "htz-line";
    el.style.top = `${y(line)}px`;
    const primary = document.createElement("div");
    primary.className = "htz-primary";
    primary.textContent = line.text;
    if (line.label) {
      const label = document.createElement("span");
      label.className = "htz-label";
      label.textContent = ABBREVIATIONS[line.label];
      primary.append(" ", label);
    }
    const clock = document.createElement("div");
    clock.className = "htz-clock";
    clock.textContent = clockTime(line.instant, zone);
    el.append(primary, clock);
    v.lines.append(el);
  }
}

/** The first colour behind `el` that isn't see-through, for covering
    Calendar's hours with what they were drawn on. */
function backgroundBehind(el: HTMLElement): string {
  for (let node: HTMLElement | null = el; node; node = node.parentElement) {
    const colour = getComputedStyle(node).backgroundColor;
    if (!/^(transparent|rgba\(.*,\s*0\))$/.test(colour)) return colour;
  }
  return "white";
}

/** Where chips can be: the grid, and any layer hung off the body beside it,
    as Calendar draws a chip being dragged out in a layer of its own outside
    `[role="main"]` and moves it into the grid only once the drag ends. The
    extension's own layers, Calendar's dialogs, and what holds the grid
    (its sidebar and header) are left out. */
function chipRoots(g: Grid): Element[] {
  const layers = [...document.body.children].filter(
    (el) =>
      !el.contains(g.main) &&
      !el.id.startsWith("horizon-time-") &&
      el.getAttribute("role") !== "dialog" &&
      !/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|LINK|META)$/.test(el.tagName),
  );
  return [g.main, ...layers];
}

/** The clock times Calendar writes on a chip, the chip, and the day it's
    in, for each chip over the timed grid: any text in the view that reads
    as clock times, in the nearest absolutely placed element holding it,
    over a day column. Reads layout only. */
function chipTimes(g: Grid) {
  const days = dated.map((d) => ({ ...d, box: d.el.getBoundingClientRect() }));
  const found: {
    text: Text;
    chip: HTMLElement;
    box: DOMRect;
    date: CalendarDate;
    at: NonNullable<ReturnType<typeof findClockText>>;
  }[] = [];
  for (const root of chipRoots(g)) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node as Text;
      // Cheap enough to run on every text node; the rest only on a time.
      if (!/\d/.test(text.data)) continue;
      const at = findClockText(text.data);
      if (!at) continue;
      if (text.parentElement?.closest('[role="dialog"]')) continue;
      let chip: HTMLElement | null = null;
      for (
        let el = text.parentElement;
        el && el !== root;
        el = el.parentElement
      )
        if (/^(absolute|fixed)$/.test(getComputedStyle(el).position)) {
          chip = el;
          break;
        }
      if (!chip) continue;
      const box = chip.getBoundingClientRect();
      const centre = box.left + box.width / 2;
      const day = days.find(
        (d) =>
          centre >= d.box.left &&
          centre < d.box.right &&
          box.top >= d.box.top - SLACK &&
          box.bottom <= d.box.bottom + SLACK,
      );
      if (day) found.push({ text, chip, box, date: day.date, at });
    }
  }
  return found;
}

/** One chip's times in Horizon Time, where and how to draw them. */
interface ChipLabel {
  text: string;
  style: Partial<CSSStyleDeclaration>;
}

/** What the chip layer last drew, so a sync that changes nothing on the
    chips writes nothing. */
let chipsKey = "";

/**
 * Reads where Calendar's clock times are on each event chip and what they
 * are in Horizon Time, and returns the writes that cover them, on the
 * chip's own colours and in its own type, so the grid reads as the gutter
 * does. Split so a sync reads all its layout before it writes any: a read
 * after a write makes the browser lay the page out again, once a chip, and
 * a drag syncs every frame.
 *
 * The minutes are the chip's own, read from its text, not from where it's
 * drawn (`chip-times.ts`). Calendar's text that isn't shown (screen
 * readers' descriptions, text cut off by a short chip) is left alone, a
 * chip whose times can't be read keeps Calendar's, and nothing is drawn
 * over a dialog of Calendar's, such as an event's popover.
 */
function readChipTimes(
  v: View,
  place: Settings["place"],
  zone: string,
): () => void {
  const labels: ChipLabel[] = [];
  if (grid && place) {
    const g = grid;
    const first = g.columns[0].el.getBoundingClientRect();
    const dialogs = [
      ...document.querySelectorAll<HTMLElement>('[role="dialog"]'),
    ]
      .map((d) => d.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0);
    for (const { text, box, date, at } of chipTimes(g)) {
      const range = document.createRange();
      range.setStart(text, at.index);
      range.setEnd(text, at.index + at.length);
      const shown = range.getBoundingClientRect();
      if (
        shown.width < 2 ||
        shown.height < 2 ||
        shown.left >= box.right ||
        shown.top + shown.height / 2 > box.bottom
      )
        continue;
      const right = box.right;
      if (
        dialogs.some(
          (d) =>
            d.left < right &&
            d.right > shown.left &&
            d.top < shown.bottom &&
            d.bottom > shown.top,
        )
      )
        continue;
      const top = (box.top - first.top) / g.hourHeight;
      // The start's hour is resolved nearest the chip's top, the end's
      // nearest its bottom.
      const near = (i: number) =>
        i === 0 ? top : top + box.height / g.hourHeight;
      const readings = at.times.map(
        (time, i) =>
          readout(
            instantAt(date, resolveHours(time, near(i)), zone),
            place,
            zone,
          )?.reading,
      );
      if (readings.some((r) => !r)) continue;
      const style = getComputedStyle(text.parentElement!);
      const width = right - shown.left;
      labels.push({
        text: readings.join(" – "),
        style: {
          left: `${shown.left - first.left}px`,
          top: `${shown.top - first.top}px`,
          height: `${shown.height}px`,
          lineHeight: `${shown.height}px`,
          minWidth: `${Math.min(shown.width, width)}px`,
          maxWidth: `${width}px`,
          font: style.font,
          letterSpacing: style.letterSpacing,
          color: style.color,
          backgroundColor: backgroundBehind(text.parentElement!),
        },
      });
    }
  }
  return () => {
    const key = JSON.stringify(labels);
    if (key === chipsKey) return;
    chipsKey = key;
    v.chipLabels.replaceChildren(
      ...labels.map(({ text, style }) => {
        const label = document.createElement("div");
        label.className = "htz-chip-time";
        label.textContent = text;
        Object.assign(label.style, style);
        return label;
      }),
    );
  };
}

/** Lays the column over Calendar's hours in view and lines it up with the
    grid as it scrolls. Reads all its layout first and returns the writes,
    so a sync or a scroll lays the page out once, not once a day column. */
function readPosition(v: View): () => void {
  if (!grid || !column) return () => {};
  const first = grid.columns[0].el.getBoundingClientRect();
  const last = (
    grid.columns.at(-1) ?? grid.columns[0]
  ).el.getBoundingClientRect();
  const visible = grid.scroller.getBoundingClientRect();
  const day = column.getBoundingClientRect();
  const width = Math.max(hoursWidth(grid), WIDTH);
  const mainStyle = getComputedStyle(grid.main);
  const fontFamily = mainStyle.fontFamily;
  const color = mainStyle.color;
  const backgroundColor = backgroundBehind(grid.columns[0].el);
  const boxes = dated.map(({ el }) => el.getBoundingClientRect());
  // The grid in view, clipped to the viewport: where the lines are seen.
  const top = Math.max(visible.top, 0);
  const bottom = Math.min(visible.bottom, window.innerHeight);
  const shift = `translateY(${day.top - top}px)`;
  const over = {
    left: `${first.left}px`,
    top: `${top}px`,
    width: `${last.right - first.left}px`,
    height: `${Math.max(0, bottom - top)}px`,
  };

  return () => {
    Object.assign(v.root.style, {
      left: `${first.left - width}px`,
      top: `${top}px`,
      width: `${width}px`,
      height: `${Math.max(0, bottom - top)}px`,
      fontFamily,
      color,
      backgroundColor,
    });
    v.lines.style.transform = shift;
    Object.assign(v.sky.style, over);
    v.skyDays.style.transform = shift;
    Object.assign(v.chips.style, over);
    v.chipLabels.style.transform = shift;
    const days = v.skyDays.children;
    boxes.forEach((box, i) => {
      const target = days[i] as HTMLElement | undefined;
      if (!target) return;
      target.style.left = `${box.left - first.left}px`;
      target.style.width = `${box.width}px`;
    });
  };
}

/** The reading where the pointer is, at its height against the inner right
    edge of the day column under it, so the gutter's own labels stay in view
    and the tag stays put as the pointer moves across the day: the moment
    it's on, read as the gutter reads. While a button is held, as an event
    is dragged out or moved, it reads in Horizon Time alone, and sits just
    outside the day, past its right edge or else its left: the chip being
    dragged fills the day's width, so anywhere inside it would cover the
    times Calendar writes on the chip. While one of Calendar's dialogs is
    open, as its quick editor or an event's popover, there's no tag: the
    dialog reads the event, and the tag would sit against its edge. */
function showPointer(x: number, y: number, dragging: boolean) {
  const v = view;
  if (!v) return;
  const { place } = settings;
  const hit =
    grid && place && clockAgrees !== false
      ? dated.find(({ el }) => {
          const r = el.getBoundingClientRect();
          return x >= r.left && x < r.right && y >= r.top && y < r.bottom;
        })
      : undefined;
  const visible = v.root.getBoundingClientRect();
  if (
    !hit ||
    !grid ||
    !place ||
    y < visible.top ||
    y > visible.bottom ||
    calendarDialog()
  ) {
    v.pointer.hidden = true;
    return;
  }
  const day = hit.el.getBoundingClientRect();
  const hours = (y - day.top) / grid.hourHeight;
  const zone = timeZone();
  const read = readout(instantAt(hit.date, hours, zone), place, zone);
  if (!read) {
    v.pointer.hidden = true;
    return;
  }
  const lines: [className: string, text: string][] = [
    ["htz-primary", read.reading],
  ];
  if (read.flipside) lines.push(["htz-flipside", read.flipside]);
  if (!dragging) lines.push(["htz-clock", read.clock]);
  // Rebuilt only when the reading changes, which is once a minute's worth of
  // movement rather than every pixel.
  const key = JSON.stringify(lines);
  if (key !== pointerKey) {
    pointerKey = key;
    v.pointer.replaceChildren(
      ...lines.map(([className, text]) => {
        const el = document.createElement("div");
        el.className = className;
        el.textContent = text;
        return el;
      }),
    );
  }
  const { fontFamily, color, backgroundColor } = v.root.style;
  Object.assign(v.pointer.style, { fontFamily, color, backgroundColor });
  v.pointer.hidden = false;
  const { width, height } = v.pointer.getBoundingClientRect();
  const left = dragging
    ? besideDay(day, width)
    : // Against the column's right, but never past its left where the
      // column is narrower than the tag.
      Math.max(day.right - POINTER_INSET - width, day.left);
  const top = Math.min(
    Math.max(y - height / 2, EDGE_GAP),
    window.innerHeight - EDGE_GAP - height,
  );
  v.pointer.style.left = `${left}px`;
  v.pointer.style.top = `${top}px`;
}

/** Where a tag `width` wide sits clear of `day`: past its right edge where
    the window has room, else past its left, and never off the window. */
function besideDay(day: DOMRect, width: number): number {
  const right = day.right + POINTER_INSET;
  if (right + width <= window.innerWidth - EDGE_GAP) return right;
  return Math.max(day.left - POINTER_INSET - width, EDGE_GAP);
}

/** The lines the pointer's tag last showed, so an unchanged reading isn't
    redrawn. */
let pointerKey = "";

function onScroll() {
  if (view && grid) readPosition(view)();
}

// MARK: Events

/** What the service worker can do in Calendar: whether this build reaches
    its API, and whether the person has let it. */
let api = { available: false, connected: false };

async function refreshApi() {
  if (!extensionAlive()) return retire();
  // Cut off while asking, the question rejects rather than answering.
  const reply = await ask({ op: "status" }).catch(() => null);
  if (!extensionAlive()) return retire();
  if (reply?.ok && "available" in reply) {
    api = { available: reply.available, connected: reply.connected };
    removeCard();
    queueSync();
  }
}

const sheetContext = () => ({
  place: settings.place!,
  timeZone: timeZone(),
  api: api.available,
});

function openEdit(event: EventView) {
  if (settings.place) openSheet({ kind: "edit", event }, sheetContext());
}

/** The default length of a new event clicked rather than drawn out. */
const NEW_EVENT_MS = 60 * 60_000;

/** A new event being drawn out with Alt (Option) held, snapped to quarter
    hours of Horizon Time (`SunSnap` in the iOS app), so sunrise, solar noon
    and sunset can each be placed exactly. Calendar's own drag, without Alt,
    is left alone. */
let draft: {
  date: CalendarDate;
  column: HTMLElement;
  from: number;
  to: number;
  el: HTMLElement;
} | null = null;

/** The instant at a height on a day column, on Calendar's clock. */
function instantOn(column: { el: HTMLElement; date: CalendarDate }, y: number) {
  const hours = (y - column.el.getBoundingClientRect().top) / grid!.hourHeight;
  return instantAt(column.date, Math.min(Math.max(hours, 0), 24), timeZone());
}

function drawDraft() {
  if (!draft || !grid || !view) return;
  const zone = timeZone();
  const index = dated.findIndex((d) => d.el === draft!.column);
  const day = view.skyDays.children[index] as HTMLElement | undefined;
  if (!day) return;
  const a = Math.min(draft.from, draft.to);
  const b = Math.max(draft.from, draft.to);
  const top = wallClock(a, zone).hours * grid.hourHeight;
  const bottom = wallClock(b, zone).hours * grid.hourHeight;
  if (!draft.el.isConnected) day.append(draft.el);
  draft.el.style.top = `${top}px`;
  draft.el.style.height = `${Math.max(bottom - top, 4)}px`;
}

function startDraft(event: PointerEvent) {
  if (!event.altKey || event.button !== 0 || !grid || !settings.place) return;
  if (clockAgrees === false) return;
  const hit = dated.find(({ el }) => {
    const r = el.getBoundingClientRect();
    return (
      event.clientX >= r.left &&
      event.clientX < r.right &&
      event.clientY >= r.top &&
      event.clientY < r.bottom
    );
  });
  if (!hit) return;
  // Calendar's own drag would start too.
  event.preventDefault();
  event.stopPropagation();
  const place = settings.place;
  const from = snapToSun(instantOn(hit, event.clientY), place);
  const el = document.createElement("div");
  el.className = "htz-draft";
  draft = { date: hit.date, column: hit.el, from, to: from, el };
  drawDraft();

  const move = (e: PointerEvent) => {
    if (!draft) return;
    e.preventDefault();
    e.stopPropagation();
    draft.to = snapToSun(instantOn(hit, e.clientY), place);
    drawDraft();
    // Stopped here, so the document's own listener never sees it.
    queuePointer(e);
  };
  const up = (e: PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    window.removeEventListener("pointermove", move, true);
    window.removeEventListener("pointerup", up, true);
    if (!draft) return;
    const [start, end] =
      draft.to === draft.from
        ? [draft.from, draft.from + NEW_EVENT_MS]
        : [Math.min(draft.from, draft.to), Math.max(draft.from, draft.to)];
    draft.el.remove();
    draft = null;
    openSheet({ kind: "new", start, end }, sheetContext());
  };
  const options = { capture: true, signal: life.signal };
  window.addEventListener("pointermove", move, options);
  window.addEventListener("pointerup", up, options);
}

// The click that ends a draft would otherwise reach Calendar, which opens its
// own quick editor on a click in the grid.
window.addEventListener(
  "click",
  (event) => {
    if (event.altKey && grid?.main.contains(event.target as Node)) {
      event.preventDefault();
      event.stopPropagation();
    }
  },
  { capture: true, signal: life.signal },
);

// MARK: Start

async function start() {
  settings = await readSettings();
  onSettingsChanged((next) => {
    settings = next;
    drawnKey = "";
    queueSync();
  });

  mutations.observe(document.body, {
    childList: true,
    subtree: true,
    // A chip's times change in place as a draft is dragged out.
    characterData: true,
    attributes: true,
    attributeFilter: ["data-datekey", "role"],
  });
  document.addEventListener("scroll", onScroll, {
    capture: true,
    passive: true,
    signal: life.signal,
  });
  window.addEventListener("resize", queueSync, {
    passive: true,
    signal: life.signal,
  });
  // Pointer events still arrive while Calendar drags out a new event, so
  // the reading follows the drag.
  document.addEventListener("pointermove", queuePointer, {
    capture: true,
    passive: true,
    signal: life.signal,
  });
  document.addEventListener(
    "click",
    (event) => noteClick(event.target, grid?.main ?? null),
    { capture: true, passive: true, signal: life.signal },
  );
  window.addEventListener("pointerdown", startDraft, {
    capture: true,
    signal: life.signal,
  });
  window.addEventListener("focus", () => void refreshApi(), {
    signal: life.signal,
  });
  void refreshApi();
  document.addEventListener("pointerleave", hidePointer, {
    signal: life.signal,
  });
  // Once a minute, so the gutter moves on to the new today at midnight.
  ticking = setInterval(queueSync, 60_000);
  queueSync();
}

void start();
